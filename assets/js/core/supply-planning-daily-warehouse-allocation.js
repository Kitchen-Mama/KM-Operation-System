// Shared 3PL allocation: date first, then ascending priority, proportional within a rank.
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') {
    window.KM = window.KM || {}; window.KM.core = window.KM.core || {};
    window.KM.core.dailyWarehouseAllocation = api;
  }
  return api;
})(this, function () {
  'use strict';
  var EPS = 1e-9, VERSION = 'DAILY_3PL_V1';
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function qty(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }
  function day(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v; }
  function fail(code) { return { ready: false, issues: [{ code: code }], version: VERSION }; }
  // Thrown by flow() when the predecessor chain from the sink does not lead back to the source. allocate() turns it
  // into an explicit refusal of this one problem; no quantity is chosen and nothing partial is returned.
  var STALLED = { stalled: true };

  // Small residual network, also used for integer rounding. Reverse edges allow a flexible receiver to
  // move to another warehouse rather than starving a receiver that can use only one warehouse.
  function network(n) {
    var g = []; for (var i = 0; i < n; i++) g.push([]);
    function add(a, b, cap, cost) {
      var e = { to: b, rev: g[b].length, cap: cap, initial: cap, cost: cost || 0 };
      g[a].push(e); g[b].push({ to: a, rev: g[a].length - 1, cap: 0, initial: 0, cost: -(cost || 0) });
      return e;
    }
    function flow(s, t, limit) {
      var sent = 0;
      while (sent + EPS < limit) {
        var dist = [], prev = [], k, a;
        for (k = 0; k < n; k++) dist[k] = Infinity;
        dist[s] = 0;
        for (k = 0; k < n - 1; k++) {
          var changed = false;
          for (a = 0; a < n; a++) {
            if (!isFinite(dist[a])) continue;
            for (var j = 0; j < g[a].length; j++) {
              var e = g[a][j], nd = dist[a] + e.cost;
              if (e.cap > EPS && nd < dist[e.to] - 1e-12) { dist[e.to] = nd; prev[e.to] = [a, j]; changed = true; }
            }
          }
          if (!changed) break;
        }
        if (!prev[t]) break;
        // A chain that reaches the source visits no node twice, so it has at most n - 1 hops. More than n hops
        // means the chain is a closed loop (the integer layer's tie step equals the search tolerance), and the
        // walk would never end. On every input that returns without this guard the branch is never taken.
        var q = limit - sent, v = t, hops = 0;
        while (v !== s) { var p = prev[v]; q = Math.min(q, g[p[0]][p[1]].cap); v = p[0]; if (++hops > n) throw STALLED; }
        v = t;
        while (v !== s) { var pp = prev[v], ee = g[pp[0]][pp[1]]; ee.cap -= q; g[v][ee.rev].cap += q; v = pp[0]; }
        sent += q;
      }
      return sent;
    }
    function reachable(s) {
      var seen = {}, queue = [s]; seen[s] = true;
      for (var i = 0; i < queue.length; i++) g[queue[i]].forEach(function (e) { if (e.cap > EPS && !seen[e.to]) { seen[e.to] = true; queue.push(e.to); } });
      return seen;
    }
    return { add: add, flow: flow, reachable: reachable };
  }

  // Plain max-flow (Dinic, no costs) for the R11 source-repair network; edge.flow is the units carried.
  function maxflow(n) {
    var g = []; for (var i = 0; i < n; i++) g.push([]);
    function add(a, b, cap) {
      var e = { to: b, rev: g[b].length, cap: cap, flow: 0 };
      g[a].push(e); g[b].push({ to: a, rev: g[a].length - 1, cap: 0, flow: 0 });
      return e;
    }
    function residual(e) { return e.cap - e.flow; }
    function run(s, t, limit) {
      var sent = 0, level, it;
      function dfs(v, pushed) {
        if (v === t) return pushed;
        for (; it[v] < g[v].length; it[v]++) {
          var e = g[v][it[v]];
          if (level[e.to] !== level[v] + 1 || !(residual(e) > EPS)) continue;
          var d = dfs(e.to, Math.min(pushed, residual(e)));
          if (d > EPS) { e.flow += d; g[e.to][e.rev].flow -= d; return d; }
        }
        return 0;
      }
      while (sent + EPS < limit) {
        level = []; for (var k = 0; k < n; k++) level[k] = -1;
        level[s] = 0; var queue = [s];
        for (var q = 0; q < queue.length; q++) g[queue[q]].forEach(function (e) { if (level[e.to] < 0 && residual(e) > EPS) { level[e.to] = level[queue[q]] + 1; queue.push(e.to); } });
        if (level[t] < 0) break;
        it = []; for (k = 0; k < n; k++) it[k] = 0;
        for (;;) { var f = dfs(s, limit - sent); if (!(f > EPS)) break; sent += f; if (!(sent + EPS < limit)) break; }
      }
      return sent;
    }
    function reachable(s) {
      var seen = {}, queue = [s]; seen[s] = true;
      for (var i = 0; i < queue.length; i++) g[queue[i]].forEach(function (e) { if (residual(e) > EPS && !seen[e.to]) { seen[e.to] = true; queue.push(e.to); } });
      return seen;
    }
    return { add: add, run: run, reachable: reachable };
  }

  function match(pools, receivers, wants, fraction) {
    var net = network(pools.length + receivers.length + 2), sink = pools.length + receivers.length + 1, edges = [], target = 0;
    pools.forEach(function (p, i) {
      net.add(0, i + 1, p.available);
      receivers.forEach(function (r, j) {
        if (r.warehouseIds.indexOf(p.warehouseId) !== -1) edges.push({ i: i, j: j, e: net.add(i + 1, pools.length + j + 1, p.available) });
      });
    });
    receivers.forEach(function (r, j) { var q = wants[r.key] * fraction; target += q; net.add(pools.length + j + 1, sink, q); });
    var sent = net.flow(0, sink, target);
    return { feasible: target - sent < EPS, edges: edges, reachable: net.reachable(0), offset: pools.length + 1 };
  }

  // Weighted progressive filling on an eligibility graph. A tight warehouse subset is frozen;
  // the other receivers can continue filling from their remaining eligible warehouses.
  // R11 source repair: HOW MUCH a receiver gets on a day (date first, ascending priority, proportional within a rank)
  // is decided against what the lots could still give if the units already allocated on earlier days - and earlier
  // in this day - were drawn from another member warehouse holding a lot dated on or before their demand day
  // (ctx.history). An earlier quantity is never reduced; only WHICH warehouse supplied it may change (ctx.commit
  // re-sources the whole history only when today's quantities cannot be drawn from what the earlier picks left).
  // Without it, an arbitrary early pick by a site that can use two warehouses could empty the only warehouse
  // another site can use, and that site lost units while stock it could not reach sat unallocated.
  function proportional(ctx, receivers, wants) {
    var pending = receivers.filter(function (r) { return wants[r.key] > EPS; });
    function keyList(list) { return list.map(function (r) { return r.key; }).join('|'); }
    while (pending.length) {
      if (!ctx.usable()) break;
      var pools = ctx.pools(), full = match(pools, pending, wants, 1), result = full, ratio = 1, frozen = pending;
      if (!full.feasible) {
        // The unchanged per-day solve on what the earlier picks left (identical to the pre-R11 result whenever
        // re-sourcing cannot do better - same ratio, same frozen set, same draws).
        var lo = 0, hi = 1, k, mid;
        for (k = 0; k < 45; k++) { mid = (lo + hi) / 2; if (match(pools, pending, wants, mid).feasible) lo = mid; else hi = mid; }
        ratio = Math.max(0, lo - 1e-10);
        result = match(pools, pending, wants, ratio);
        var cut = match(pools, pending, wants, Math.min(1, hi + 1e-7));
        frozen = pending.filter(function (r, i) { return !cut.reachable[cut.offset + i]; });
        if (!frozen.length) frozen = pending;
        // Could re-sourcing earlier picks give today's pending receivers more, or free a receiver the earlier picks froze?
        // Feasibility is measured against the history's own float floor (its shortfall with nothing new added), so
        // rounding dust accumulated over many days never reads as "no capacity".
        var floor0 = ctx.history(pending, wants, 0).routedShort;
        var hfeasible = function (f) { return ctx.history(pending, wants, f).routedShort - floor0 < EPS; };
        var hcut = ctx.history(pending, wants, Math.min(1, hi + 1e-7));
        var hfrozen = pending.filter(function (r, i) { return !hcut.reachable[hcut.nodeOf[i]]; });
        if (hcut.routedShort - floor0 < EPS || keyList(hfrozen.length ? hfrozen : pending) !== keyList(frozen)) {
          result = null; ratio = 1; frozen = pending;
          if (!hfeasible(1)) {
            lo = 0; hi = 1;
            for (k = 0; k < 45; k++) { mid = (lo + hi) / 2; if (hfeasible(mid)) lo = mid; else hi = mid; }
            ratio = Math.max(0, lo - 1e-10);
            var hc = ctx.history(pending, wants, Math.min(1, hi + 1e-7));
            frozen = pending.filter(function (r, i) { return !hc.reachable[hc.nodeOf[i]]; });
            if (!frozen.length) frozen = pending;
          }
        }
      }
      var keys = {}; frozen.forEach(function (r) { keys[r.key] = true; });
      ctx.commit(pending, keys, wants, ratio, result);
      pending = pending.filter(function (r) { return !keys[r.key]; });
    }
  }

  // Termination guard only (R13 section 2): the allocation itself is allocateUnguarded, unchanged, R11 source repair
  // included. A stalled search refuses the whole problem with the existing rounding code plus a detail that tells it
  // apart from a real infeasibility. No new fairness or tie policy.
  function allocate(input) {
    try { return input && input.allocationPolicy === 'STOCK_18D_THEN_FC' ? allocateFullStock(input) : allocateUnguarded(input); }
    catch (e) {
      if (e !== STALLED) throw e;
      return { ready: false, issues: [{ code: 'ALLOCATION_ROUNDING_INFEASIBLE', detail: 'PREDECESSOR_CYCLE' }], version: VERSION };
    }
  }

  // Physical stock ownership is not demand coverage: protect 18 days, then distribute surplus by FC.
  // Incoming stock retains date-first coverage and cannot cover demand already funded by opening stock.
  function allocateFullStock(input) {
    if (!Array.isArray(input.receivers) || !Array.isArray(input.lots)) return fail('ALLOCATION_SCOPE_INVALID');
    var checked = allocateUnguarded(input, true);
    if (!checked.ready) return checked;
    var receivers = input.receivers.slice().sort(function (a, b) { return cmp(a.key, b.key); });
    if (receivers.some(function (r) { return !qty(r.forecastQty); })) return fail('ALLOCATION_FORECAST_UNKNOWN');
    var end = Date.parse(input.calculationDate + 'T00:00:00Z') + 18 * 864e5;
    var opening = input.lots.filter(function (l) { return l.opening; });
    var future = input.lots.filter(function (l) { return !l.opening; });
    var baseReceivers = receivers.map(function (r) { return Object.assign({}, r, { demand: r.demand.filter(function (d) { return Date.parse(d.date + 'T00:00:00Z') <= end; }) }); });
    var base = allocateUnguarded(Object.assign({}, input, { roundingPolicy: 'FLOOR_PER_WAREHOUSE', lots: opening, receivers: baseReceivers }));
    if (!base.ready) return base;
    var bySite = {}, reconciliation = [], seen = {};
    receivers.forEach(function (r) { bySite[r.key] = { openingQty: 0, incoming: [], warehouses: {}, exactQty: 0, allocatedQty: 0, base18Qty: 0, surplusQty: 0, demandCoveredQty: 0 }; });
    base.reconciliation.forEach(function (l) {
      if (seen[l.warehouseId]) return;
      seen[l.warehouseId] = true;
      var group = base.reconciliation.filter(function (x) { return x.warehouseId === l.warehouseId; });
      var pool = group.reduce(function (n, x) { return n + x.poolQty; }, 0), amount = {}, baseQty = {}, used = 0;
      group.forEach(function (x) { x.perSite.forEach(function (s) { baseQty[s.siteKey] = (baseQty[s.siteKey] || 0) + s.qty; used += s.qty; }); });
      var eligible = receivers.filter(function (r) { return r.warehouseIds.indexOf(l.warehouseId) !== -1; });
      var denominator = eligible.reduce(function (n, r) { return n + r.forecastQty; }, 0), remaining = pool - used;
      eligible.forEach(function (r) {
        var weighted = denominator > 0 ? remaining * (r.forecastQty / denominator) : 0;
        var whole = Math.floor(weighted);
        amount[r.key] = (baseQty[r.key] || 0) + whole;
        var out = bySite[r.key];
        out.base18Qty += baseQty[r.key] || 0; out.openingQty += amount[r.key]; out.exactQty += (baseQty[r.key] || 0) + weighted;
        out.warehouses[l.warehouseId] = amount[r.key];
      });
      // Draw each integer site assignment from the warehouse's actual lots, once, in stable lot order.
      group.forEach(function (x) {
        var left = x.poolQty, perSite = [];
        eligible.forEach(function (r) { var q = Math.min(left, amount[r.key] || 0); if (q > 0) { perSite.push({siteKey:r.key,qty:q}); amount[r.key] -= q; left -= q; } });
        reconciliation.push({lotId:x.lotId,warehouseId:x.warehouseId,poolQty:x.poolQty,allocatedQty:x.poolQty-left,unallocatedQty:left,perSite:perSite,
          unallocatedReason:left > 0 ? denominator > 0 ? 'FLOOR_REMAINDER' : 'ZERO_FORECAST_DENOMINATOR' : ''});
      });
    });
    var inReceivers = receivers.map(function (r) { return Object.assign({}, r, { ownedOpeningQty:r.ownedOpeningQty + bySite[r.key].openingQty }); });
    var incoming = allocateUnguarded(Object.assign({}, input, {roundingPolicy:'FLOOR_PER_WAREHOUSE',lots:future,receivers:inReceivers}));
    if (!incoming.ready) return incoming;
    receivers.forEach(function (r) {
      var out=bySite[r.key], inc=incoming.bySite[r.key];
      out.incoming=inc.incoming; out.allocatedQty=out.openingQty+inc.allocatedQty; out.exactQty+=inc.exactQty;
      Object.keys(inc.warehouses).forEach(function(w){out.warehouses[w]=(out.warehouses[w]||0)+inc.warehouses[w];});
      var own=r.ownedOpeningQty, shared=out.openingQty, added={};
      r.demand.slice().sort(function(a,b){return cmp(a.date,b.date);}).forEach(function(d){
        (r.ownedIncoming||[]).forEach(function(e){if(e.eta<=d.date&&!added[e.incomingId]){own+=e.qty;added[e.incomingId]=true;}});
        var owned=Math.min(own,d.qty);own-=owned;shared-=Math.min(shared,d.qty-owned);
      });
      out.demandCoveredQty=out.openingQty-shared;
      out.surplusQty=out.openingQty-out.demandCoveredQty;
    });
    return {ready:true,version:'WAREHOUSE_STOCK_18D_FC_V1',allocationPolicy:'STOCK_18D_THEN_FC',roundingPolicy:'FLOOR_PER_WAREHOUSE',
      bySite:bySite,reconciliation:reconciliation.concat(incoming.reconciliation),sourceRepairs:base.sourceRepairs+incoming.sourceRepairs,issues:[]};
  }

  function allocateUnguarded(input, validateOnly) {
    if (!input || !input.company || !input.country || !input.sku || !day(input.calculationDate)) return fail('ALLOCATION_SCOPE_INVALID');
    var receivers = (input.receivers || []).slice().sort(function (a, b) { return cmp(a.key, b.key); });
    var lots = (input.lots || []).slice().sort(function (a, b) { return cmp(a.date, b.date) || cmp(a.id, b.id); });
    var rmap = {}, ids = {}, dates = {}, bad = null;
    receivers.forEach(function (r) {
      if (!r.key || rmap[r.key] || r.company !== input.company || r.country !== input.country || r.sku !== input.sku ||
          !qty(r.priority) || !Array.isArray(r.warehouseIds) || !r.warehouseIds.length || !qty(r.ownedOpeningQty) || !Array.isArray(r.demand)) bad = 'ALLOCATION_RECEIVER_INVALID';
      rmap[r.key] = { receiver: r, balance: r.ownedOpeningQty, byDate: {}, exact: {}, owned: r.ownedIncoming || [] };
      (r.demand || []).forEach(function (d) {
        var end = new Date(Date.parse(input.calculationDate + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10);
        if (!day(d.date) || d.date <= input.calculationDate || d.date > end || !qty(d.qty)) bad = 'ALLOCATION_DEMAND_INVALID';
        dates[d.date] = true; rmap[r.key].byDate[d.date] = (rmap[r.key].byDate[d.date] || 0) + d.qty;
      });
      var ownedIds = {};
      (r.ownedIncoming || []).forEach(function (e) {
        if (!e.incomingId || ownedIds[e.incomingId] || !day(e.eta) || !qty(e.qty)) bad = 'ALLOCATION_OWNED_INCOMING_INVALID';
        ownedIds[e.incomingId] = true;
      });
    });
    lots.forEach(function (l) {
      if (!l.id || ids[l.id] || !l.warehouseId || !day(l.date) || !Number.isSafeInteger(l.qty) || l.qty < 0 ||
          (l.opening && l.date > input.calculationDate) || l.company !== input.company || l.country !== input.country || l.sku !== input.sku) bad = 'ALLOCATION_LOT_INVALID';
      ids[l.id] = true;
    });
    if (bad) return fail(bad);
    if (validateOnly) return {ready:true};
    var remaining = lots.map(function (l) { return l.qty; }), exactByLot = lots.map(function () { return {}; });
    // R11 source repair state. Epoch e = the set of lots dated on or before a demand day (e = how many distinct lot dates
    // are <= that day), so a lot serves a day only from its own date. fixed[key][e] = units ALREADY decided for that
    // receiver on demand days of epoch e (quantities, independent of which lot supplied them).
    var lotDates = [], fixed = {}, repairs = 0, repairFailed = false;
    lots.forEach(function (l) { if (lotDates.indexOf(l.date) === -1) lotDates.push(l.date); });
    var lotEpoch = lots.map(function (l) { return lotDates.indexOf(l.date) + 1; });
    function epochOf(date) { var e = 0; lotDates.forEach(function (d) { if (d <= date) e++; }); return e; }
    receivers.forEach(function (r) { fixed[r.key] = {}; });
    // Can every decided quantity (plus `fraction` of today's wants for `pending`) be supplied by member lots dated on or
    // before its demand day, if earlier picks may be re-sourced? Returns the residual reachability for the frozen cut.
    // Sparse network: per warehouse a chain of epoch nodes (stock of an earlier epoch may flow forward to a later one, never
    // back), each lot entering its warehouse's chain at its own epoch; receiver-epoch nodes draw from their member chains.
    var whIds = [], E = lotDates.length;
    lots.forEach(function (l) { if (whIds.indexOf(l.warehouseId) === -1) whIds.push(l.warehouseId); });
    whIds.sort(cmp);
    function chainNode(w, e) { return 1 + w * E + (e - 1); }
    function historyNet(pending, wants, fraction, epoch) {
      var pend = {}, nodes = [], nodeOf = [], base = 1 + whIds.length * E;
      pending.forEach(function (r, i) { pend[r.key] = i; });
      receivers.forEach(function (r) {
        var f = fixed[r.key], es = Object.keys(f).map(Number);
        if (pend[r.key] !== undefined && es.indexOf(epoch) === -1) es.push(epoch);
        es.sort(function (a, b) { return a - b; }).forEach(function (e) {
          var q = (f[e] || 0) + (pend[r.key] !== undefined && e === epoch ? wants[r.key] * fraction : 0);
          if (pend[r.key] !== undefined && e === epoch) nodeOf[pend[r.key]] = base + nodes.length;
          else if (!(q > EPS)) return;
          nodes.push({ r: r, e: e, q: q });
        });
      });
      var net = maxflow(base + nodes.length + 1), sink = base + nodes.length, links = [], target = 0;
      lots.forEach(function (l, i) { net.add(0, chainNode(whIds.indexOf(l.warehouseId), lotEpoch[i]), l.qty); });
      whIds.forEach(function (w, wi) { for (var e = 1; e < E; e++) net.add(chainNode(wi, e), chainNode(wi, e + 1), Infinity); });
      nodes.forEach(function (nd, j) {
        if (nd.e >= 1) nd.r.warehouseIds.forEach(function (w) {
          var wi = whIds.indexOf(w); if (wi === -1) return;
          links.push({ wi: wi, e: nd.e, key: nd.r.key, edge: net.add(chainNode(wi, nd.e), base + j, Infinity) });
        });
        net.add(base + j, sink, nd.q); target += nd.q;
      });
      var sent = net.run(0, sink, target);
      return { routedShort: target - sent, target: target, reachable: net.reachable(0), nodeOf: nodeOf, links: links };
    }
    // Re-source every decided quantity at once, keeping each receiver's per-epoch totals; within a warehouse the units are
    // taken from its lots earliest first (a chain flow guarantees every epoch's draw fits the lots dated on or before it).
    // Float noise on a large history is tolerated relatively; a real shortfall is an internal error, never a silent loss.
    function repair(epoch) {
      repairs++;
      var h = historyNet([], {}, 0, epoch);
      if (!(h.routedShort < EPS * Math.max(1, h.target))) { repairFailed = true; return; }
      exactByLot = lots.map(function () { return {}; }); remaining = lots.map(function (l) { return l.qty; });
      h.links.sort(function (a, b) { return a.wi - b.wi || a.e - b.e || cmp(a.key, b.key); }).forEach(function (x) {
        var q = x.edge.flow; if (!(q > EPS)) return;
        lots.forEach(function (l, i) {
          if (!(q > EPS) || l.warehouseId !== whIds[x.wi] || lotEpoch[i] > x.e || !(remaining[i] > EPS)) return;
          var used = Math.min(q, remaining[i]); remaining[i] -= used; q -= used;
          exactByLot[i][x.key] = (exactByLot[i][x.key] || 0) + used;
        });
      });
    }
    Object.keys(dates).sort().forEach(function (date) {
      if (repairFailed) return;
      var wants = {}, epoch = epochOf(date), pp = [];
      function buildPools() {
        var pools = {};
        lots.forEach(function (l, i) {
          if (l.date > date || remaining[i] <= EPS) return;
          if (!pools[l.warehouseId]) pools[l.warehouseId] = { warehouseId: l.warehouseId, available: 0, lots: [] };
          pools[l.warehouseId].available += remaining[i]; pools[l.warehouseId].lots.push(i);
        });
        pp = Object.keys(pools).sort().map(function (k) { return pools[k]; });
      }
      buildPools();
      receivers.forEach(function (r) {
        var state = rmap[r.key];
        state.owned.forEach(function (e) { if (e.eta <= date && !state['in:' + e.incomingId]) { state.balance += e.qty; state['in:' + e.incomingId] = true; } });
        var d = state.byDate[date] || 0, covered = Math.min(d, state.balance); state.balance -= covered; wants[r.key] = d - covered;
      });
      var ctx = {
        pools: function () { return pp; },
        usable: function () { return pp.some(function (p) { return p.available > EPS; }); },
        history: function (pending, w, fraction) { return historyNet(pending, w, fraction, epoch, false); },
        commit: function (pending, keys, w, ratio, result) {
          pending.forEach(function (r) { if (keys[r.key]) fixed[r.key][epoch] = (fixed[r.key][epoch] || 0) + w[r.key] * ratio; });
          if (!result) result = match(pp, pending, w, ratio);
          if (!result.feasible) { repair(epoch); buildPools(); return; }
          result.edges.forEach(function (x) {
            var r = pending[x.j], q = Math.max(0, x.e.initial - x.e.cap), p = pp[x.i];
            if (!keys[r.key] || !(q > EPS)) return;
            p.available = Math.max(0, p.available - q);
            p.lots.forEach(function (i) {
              var used = Math.min(q, remaining[i]); if (!(used > EPS)) return;
              remaining[i] -= used; q -= used;
              exactByLot[i][r.key] = (exactByLot[i][r.key] || 0) + used;
            });
          });
        }
      };
      var ranks = {}; receivers.forEach(function (r) { (ranks[r.priority] = ranks[r.priority] || []).push(r); });
      Object.keys(ranks).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (rank) {
        if (!repairFailed) proportional(ctx, ranks[rank], wants);
      });
    });
    if (repairFailed) return fail('ALLOCATION_SOURCE_REPAIR_INFEASIBLE');

    // Integerize ONCE after all 90 days. A min-cost remainder matching preserves both warehouse-lot
    // capacity and each receiver's ceiling of its exact total, including overlapping eligibility.
    var allocated = lots.map(function () { return {}; }), floorBySite = {}, exactBySite = {}, cells = [], floorTotal = 0, exactTotal = 0;
    lots.forEach(function (l, i) {
      Object.keys(exactByLot[i]).sort().forEach(function (key) {
        var q = exactByLot[i][key];
        // Repair only accumulated IEEE-754 dust (not business fractions) before flooring.
        var dust = Math.min(1e-9, 2.220446049250313e-16 * Math.max(1, Math.abs(q)) * 1024);
        var whole = Math.floor(q + (input.roundingPolicy === 'FLOOR_PER_WAREHOUSE' ? dust : EPS));
        allocated[i][key] = whole; floorTotal += whole; exactTotal += q;
        floorBySite[key] = (floorBySite[key] || 0) + whole; exactBySite[key] = (exactBySite[key] || 0) + q;
        if (q - whole > EPS) cells.push({ i: i, key: key, fraction: q - whole });
      });
    });
    if (input.roundingPolicy !== 'FLOOR_PER_WAREHOUSE') {
    var net = network(lots.length + receivers.length + 2), sink = lots.length + receivers.length + 1;
    lots.forEach(function (l, i) {
      var used = 0; Object.keys(allocated[i]).forEach(function (key) { used += allocated[i][key]; });
      net.add(0, i + 1, l.qty - used);
    });
    receivers.forEach(function (r, j) { net.add(lots.length + j + 1, sink, Math.max(0, Math.ceil((exactBySite[r.key] || 0) - EPS) - (floorBySite[r.key] || 0))); });
    cells.sort(function (a, b) { return b.fraction - a.fraction || rmap[a.key].receiver.priority - rmap[b.key].receiver.priority || cmp(a.key, b.key) || cmp(lots[a.i].id, lots[b.i].id); });
    cells.forEach(function (c, k) {
      var j = receivers.indexOf(rmap[c.key].receiver);
      c.edge = net.add(c.i + 1, lots.length + j + 1, 1, -c.fraction + k * 1e-12);
    });
    var extra = Math.max(0, Math.round(exactTotal + EPS) - floorTotal), sent = net.flow(0, sink, extra);
    if (Math.abs(sent - extra) > EPS) return fail('ALLOCATION_ROUNDING_INFEASIBLE');
    cells.forEach(function (c) { if (c.edge.cap < 0.5) allocated[c.i][c.key]++; });
    }
    var bySite = {}, reconciliation = [];
    receivers.forEach(function (r) { bySite[r.key] = { openingQty: 0, incoming: [], warehouses: {}, exactQty: exactBySite[r.key] || 0, allocatedQty: 0 }; });
    lots.forEach(function (l, i) {
      var used = 0, perSite = [];
      Object.keys(allocated[i]).sort().forEach(function (key) {
        var q = allocated[i][key]; if (!q) return; var out = bySite[key];
        used += q; out.allocatedQty += q; out.warehouses[l.warehouseId] = (out.warehouses[l.warehouseId] || 0) + q;
        if (l.opening) out.openingQty += q;
        else out.incoming.push({ incomingId: l.id, eta: l.date, qty: q, sourceType: l.sourceType, warehouseId: l.warehouseId });
        perSite.push({ siteKey: key, qty: q });
      });
      reconciliation.push({ lotId: l.id, warehouseId: l.warehouseId, poolQty: l.qty, allocatedQty: used, unallocatedQty: l.qty - used, perSite: perSite });
    });
    return { ready: true, version: VERSION, roundingPolicy: input.roundingPolicy === 'FLOOR_PER_WAREHOUSE' ? 'FLOOR_PER_WAREHOUSE' : 'BALANCED_REMAINDER', bySite: bySite, reconciliation: reconciliation, sourceRepairs: repairs, issues: [] };
  }
  return { allocate: allocate, VERSION: VERSION };
});
