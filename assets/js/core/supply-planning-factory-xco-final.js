// Kitchen Mama Operation System — Canonical cross-company FACTORY FINAL RELEASE owner (R11 §4, KMXCO).
// -----------------------------------------------------------------------------------------------------------
// Bundled into 90_ (build-apps-script-bundle.js) and called by 43_ gapOpComputeFactoryContention_ once per CONTENDED
// master SKU, after the cross-company FIRST allocation (KMAR/KMALLOC, which already honours the source policy).
//
// WHAT IT DECIDES. Every holder of ONE master SKU holds factory CURRENT stock attributed per source warehouse. Over the
// COMPLETE cross-company holder set:
//   1. each holder keeps its own T1..T3 net need (platform gap after overseas cover) out of what it holds = PROTECTED;
//      T4 is not protected (R10/R11 decision: protect donors to T3);
//   2. only the rest of what it holds is RELEASABLE — never a future PO, never reserved units, never overseas / platform
//      stock (none of those are inputs) and never stock nobody was allocated;
//   3. released units go to holders with an uncovered T1..T3 DEFICIT in the declared order: tier (T1 < T2 < T3), then
//      allocationPriority desc, then demandKey — and ONLY from sources the approved policy allows for the receiver's
//      company (injected KMFSA.policyFor / isEligibleReceiver: CN shared, TW ResUS-only; country = warehouses.country);
//   4. SOURCE SUBSTITUTION (R11 §2.3): each deficit slot is filled by augmenting paths over the holder x source graph, so
//      a unit already given to an earlier slot (or kept for a holder's own protection) is re-routed to another legal
//      source of that slot when that frees the only source a later slot may use. Earlier slots never lose quantity, so
//      the result is the lexicographic optimum of the fill over the declared slot order — independent of input order,
//      key spelling or warehouse ids (tests compare it to an exhaustive optimum).
//   5. records a per-warehouse SOURCE LEDGER (every holder x source: initial / protected / releasable / in / out / final,
//      same-company holders included) and a TRANSFER ledger (donor -> receiver -> source -> tier), and checks the
//      conservation invariants; a violation throws — a non-conserving result is never returned.
// UNKNOWN != 0: a holder whose tier need or overseas cover is unknown is FROZEN (keeps all it holds, receives nothing)
// and named in issues; the other holders still settle. An illegal first-allocation holding, an unknown source of a
// holding, a source above its available units or a source not available by the first tier throw (fail closed).
// It does NOT cartonize (42_ owns box rounding on the final remaining need), has no I/O, clock or randomness, does
// not mutate its input. remainingByTier is the UNCARTONIZED remaining new-production need per tier after the final
// factory cover — the input the merged-production carton authority needs.

(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof root !== 'undefined' && root) { root.KMXCO = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 'kmxco-r11-1';
  var TIERS = ['T1', 'T2', 'T3', 'T4'];
  var PROTECTED_TIERS = ['T1', 'T2', 'T3'];

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function cmp(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }
  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function fail(code, msg) { var e = new RangeError(code + ': ' + msg); e.code = code; return e; }
  // Quantities are finite and non-negative. They need NOT be whole: the first allocation (KMALLOC) allocates demand
  // quantities, and planning demand carries Target% fractions. Arithmetic is kept on a 1e-6 grid (r6) and every
  // comparison uses EPS, so float noise can neither create nor lose a unit.
  var EPS = 1e-6;
  function r6(v) { return Math.round(v * 1e6) / 1e6; }
  function whole(v, name) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0) throw new RangeError('KMXCO: ' + name + ' must be a finite non-negative number (got ' + v + ')');
    return r6(v);
  }
  function need(v, name) { if (!str(v)) throw new TypeError('KMXCO: ' + name + ' is required'); return str(v); }
  // FIFO cover of a per-tier need (the T1 -> T4 order 42_ recoWsBuildMonthlyProjection_ applies to overseas then factory).
  function fifo(needByTier, qty) {
    var left = qty, covered = {}, remaining = {};
    TIERS.forEach(function (t) { var c = r6(Math.min(left, needByTier[t])); covered[t] = c; remaining[t] = r6(needByTier[t] - c); left = r6(left - c); });
    return { covered: covered, remaining: remaining, unused: left };
  }

  // input = {
  //   masterSku,
  //   pools:     [{ warehouseId, sourceCountry, availableQty, availableDate? }]   availableQty = current - reserved
  //   receivers: [{ demandKey, company, allocationPriority, tierNeed:{T1..T4}|null, overseasCoveredQty:number|null,
  //                 initialBySource:{warehouseId:qty} }]                          tierNeed null / overseas null = UNKNOWN
  //   sourcePolicy: { policyFor(country) -> policy|null, isEligibleReceiver(policy, company) -> bool }   (bundle KMFSA)
  //   tierStartDates?: { T1:'YYYY-MM-DD', ... }   when given, a source with a later availableDate is not current stock
  // }
  function releaseCrossCompanyFactorySurplus(input) {
    if (!isObj(input)) throw new TypeError('KMXCO: input must be an object');
    var masterSku = need(input.masterSku, 'masterSku');
    var policy = input.sourcePolicy;
    if (!policy || typeof policy.policyFor !== 'function' || typeof policy.isEligibleReceiver !== 'function') throw new TypeError('KMXCO: sourcePolicy (policyFor + isEligibleReceiver) is required — fail closed, never a default');
    if (!Array.isArray(input.pools) || !Array.isArray(input.receivers)) throw new TypeError('KMXCO: pools and receivers must be arrays');
    var t1Date = isObj(input.tierStartDates) ? str(input.tierStartDates.T1) : '';

    // ---- sources ----------------------------------------------------------------------------------------------
    var issues = [], pools = {}, poolIds = [];
    input.pools.forEach(function (p, i) {
      var id = need(p && p.warehouseId, 'pools[' + i + '].warehouseId');
      if (pools[id]) throw new RangeError('KMXCO: duplicate pool warehouseId "' + id + '"');
      var country = str(p.sourceCountry).toUpperCase(), pol = country ? policy.policyFor(country) : null, ad = str(p.availableDate);
      if (ad && t1Date && ad > t1Date) throw fail('FACTORY_XCO_SOURCE_NOT_CURRENT', 'source "' + id + '" is available ' + ad + ', after the first planning tier ' + t1Date + ' (a future PO / unfinished production is not releasable current stock)');
      if (!pol) issues.push({ code: 'SOURCE_POLICY_UNRESOLVED', warehouseId: id, sourceCountry: country || null });
      pools[id] = { warehouseId: id, sourceCountry: country, availableQty: whole(p.availableQty, 'pools[' + i + '].availableQty'), availableDate: ad || null, policy: pol,
        rank: !pol ? 0 : (pol.receiverCompanyKeys === null ? 2 : 1) };   // 1 = restricted (e.g. TW), 2 = shared (CN)
      poolIds.push(id);
    });
    poolIds.sort(cmp);
    function legal(wh, company) { var p = pools[wh]; return !!(p && p.policy && policy.isEligibleReceiver(p.policy, company)); }

    // ---- holders ----------------------------------------------------------------------------------------------
    var seen = {};
    var recs = input.receivers.map(function (r, i) {
      var ctx = 'receivers[' + i + ']', dk = need(r && r.demandKey, ctx + '.demandKey');
      if (seen[dk]) throw new RangeError('KMXCO: duplicate demandKey "' + dk + '"');
      seen[dk] = 1;
      var company = str(r.company), bySrc = {}, initial = 0;
      Object.keys(r.initialBySource || {}).forEach(function (wh) {
        var q = whole(r.initialBySource[wh], ctx + '.initialBySource.' + wh);
        if (!(q > 0)) return;
        if (!pools[wh]) throw new RangeError('KMXCO: ' + ctx + ' holds stock of unknown source "' + wh + '"');
        if (!legal(wh, company)) throw fail('FACTORY_XCO_ILLEGAL_INITIAL_SOURCE', '"' + dk + '" (' + company + ') was first-allocated ' + q + ' of "' + wh + '" (' + (pools[wh].sourceCountry || 'no country') + ') which the source policy does not allow it');
        bySrc[wh] = q; initial = r6(initial + q);
      });
      var frozen = null, tn = null, ov = null;
      if (r.tierNeed === null || r.tierNeed === undefined) frozen = 'FACTORY_XCO_NEED_UNKNOWN';
      else {
        if (!isObj(r.tierNeed)) throw new TypeError('KMXCO: ' + ctx + '.tierNeed must be an object or null (unknown)');
        tn = {}; TIERS.forEach(function (t) { tn[t] = whole(r.tierNeed[t], ctx + '.tierNeed.' + t); });
      }
      if (r.overseasCoveredQty === null || r.overseasCoveredQty === undefined) { if (!frozen) frozen = 'FACTORY_XCO_OVERSEAS_UNKNOWN'; }
      else ov = whole(r.overseasCoveredQty, ctx + '.overseasCoveredQty');
      var net = null, prot = initial, deficit = { T1: 0, T2: 0, T3: 0 };
      if (!frozen) {
        net = fifo(tn, ov).remaining;                      // platform need left for the factory layer (after overseas)
        var own = fifo(net, initial), t13 = 0;
        PROTECTED_TIERS.forEach(function (t) { t13 = r6(t13 + net[t]); deficit[t] = own.remaining[t]; });
        prot = Math.min(initial, t13);
      } else issues.push({ code: frozen, demandKey: dk, company: company });
      return { demandKey: dk, company: company, allocationPriority: (typeof r.allocationPriority === 'number' && isFinite(r.allocationPriority)) ? r.allocationPriority : 0,
        frozen: frozen, tierNeed: tn, overseasCoveredQty: ov, netNeed: net, initialBySource: bySrc, initialQty: initial, protectedQty: prot, deficitByTier: deficit };
    }).sort(function (a, b) { return cmp(a.demandKey, b.demandKey); });

    // physical bound of the INPUT: no source may already be over-attributed
    poolIds.forEach(function (wh) {
      var s = 0; recs.forEach(function (r) { s = r6(s + (r.initialBySource[wh] || 0)); });
      if (s > pools[wh].availableQty + EPS) throw new RangeError('KMXCO: first allocation exceeds available stock at "' + wh + '" (' + s + ' > ' + pools[wh].availableQty + ')');
    });

    // ---- graph: holder x source nodes (capacity = what that holder was first-allocated from that source) ----------
    var hs = [];
    recs.forEach(function (r, ri) {
      Object.keys(r.initialBySource).sort(function (a, b) { return (pools[a].rank - pools[b].rank) || cmp(a, b); }).forEach(function (wh) {
        hs.push({ ri: ri, wh: wh, cap: r.initialBySource[wh], used: 0 });
      });
    });
    var slots = [];   // { ri, kind:'PROTECT'|'DEFICIT', tier, demand, filled, edges:[hsIdx], flow:{hsIdx:qty} }
    function addSlot(s) { s.filled = 0; s.flow = {}; s.idx = slots.length; slots.push(s); return s; }
    // PROTECT slots: a holder's own protected need, served only by its OWN sources (restricted first) — never transferred.
    recs.forEach(function (r, ri) {
      if (!(r.protectedQty > 0)) return;
      var edges = hs.map(function (n, i) { return i; }).filter(function (i) { return hs[i].ri === ri; });
      addSlot({ ri: ri, kind: 'PROTECT', tier: null, demand: r.protectedQty, edges: edges });
    });
    // DEFICIT slots: other holders' sources the policy allows this holder; restricted sources first, then donor key, source id.
    var defs = [];
    recs.forEach(function (r, ri) { if (r.frozen) return; PROTECTED_TIERS.forEach(function (t, ti) { if (r.deficitByTier[t] > 0) defs.push({ ri: ri, tier: t, ti: ti, demand: r.deficitByTier[t] }); }); });
    defs.sort(function (a, b) { return (a.ti - b.ti) || (recs[b.ri].allocationPriority - recs[a.ri].allocationPriority) || cmp(recs[a.ri].demandKey, recs[b.ri].demandKey); });
    var hsOrderForReceiver = hs.map(function (n, i) { return i; }).sort(function (a, b) {
      return (pools[hs[a].wh].rank - pools[hs[b].wh].rank) || cmp(recs[hs[a].ri].demandKey, recs[hs[b].ri].demandKey) || cmp(hs[a].wh, hs[b].wh);
    });
    defs.forEach(function (d) {
      var r = recs[d.ri];
      var edges = hsOrderForReceiver.filter(function (i) { return hs[i].ri !== d.ri && !recs[hs[i].ri].frozen && legal(hs[i].wh, r.company); });
      addSlot({ ri: d.ri, kind: 'DEFICIT', tier: d.tier, demand: d.demand, edges: edges });
    });

    // users[hsIdx] = slots currently drawing on that node (kept in slot order for a deterministic search)
    var users = hs.map(function () { return []; });
    function setFlow(s, h, delta) {
      var cur = r6((s.flow[h] || 0) + delta);
      if (cur < -EPS) throw new RangeError('KMXCO: internal negative flow');
      if (cur <= EPS) { delete s.flow[h]; users[h] = users[h].filter(function (x) { return x !== s.idx; }); }
      else { s.flow[h] = cur; if (users[h].indexOf(s.idx) === -1) { users[h].push(s.idx); users[h].sort(function (a, b) { return a - b; }); } }
      s.filled = r6(s.filled + delta); hs[h].used = r6(hs[h].used + delta);
    }
    // Fill one slot by shortest augmenting paths: slot -> source node -> (a slot already using it, re-routed) -> another
    // legal source node ... -> a source node with free units. Previously filled slots keep their quantity.
    function augment(s0) {
      while (s0.demand - s0.filled > EPS) {
        var parentOfHs = {}, parentOfSlot = {}, seenHs = {}, seenSlot = {}, queue = [s0.idx], found = -1;
        seenSlot[s0.idx] = 1;
        for (var qi = 0; qi < queue.length && found < 0; qi++) {
          var x = slots[queue[qi]];
          for (var e = 0; e < x.edges.length; e++) {
            var h = x.edges[e]; if (seenHs[h]) continue;
            seenHs[h] = 1; parentOfHs[h] = x.idx;
            if (hs[h].cap - hs[h].used > EPS) { found = h; break; }
            for (var u = 0; u < users[h].length; u++) { var y = users[h][u]; if (seenSlot[y]) continue; seenSlot[y] = 1; parentOfSlot[y] = h; queue.push(y); }
          }
        }
        if (found < 0) return;
        // walk back: s0 takes hs1 from slot y1, y1 takes hs2 from y2, ..., the last slot takes the free node `found`
        var steps = [], h2 = found, b = r6(Math.min(s0.demand - s0.filled, hs[found].cap - hs[found].used));
        for (;;) {
          var sIdx = parentOfHs[h2], st = { slot: sIdx, take: h2 };
          steps.push(st);
          if (sIdx === s0.idx) break;
          st.give = parentOfSlot[sIdx];
          b = Math.min(b, slots[sIdx].flow[st.give] || 0);
          h2 = st.give;
        }
        if (!(b > EPS)) throw new RangeError('KMXCO: internal empty augmenting path');
        steps.forEach(function (st2) { var sl = slots[st2.slot]; setFlow(sl, st2.take, b); if (st2.give !== undefined) setFlow(sl, st2.give, -b); });
      }
    }
    slots.forEach(function (s) { if (s.kind === 'PROTECT') augment(s); });
    slots.forEach(function (s) { if (s.kind === 'PROTECT' && Math.abs(s.filled - s.demand) > EPS) throw new RangeError('KMXCO: protected need of "' + recs[s.ri].demandKey + '" not held'); });
    slots.forEach(function (s) { if (s.kind === 'DEFICIT') augment(s); });

    // ---- per holder results -----------------------------------------------------------------------------------
    recs.forEach(function (r) { r.inBySource = {}; r.outBySource = {}; r.protectedBySource = {}; r.inQty = 0; r.outQty = 0; r.inByTier = { T1: 0, T2: 0, T3: 0 }; r.pieces = []; });
    slots.forEach(function (s) {
      var r = recs[s.ri];
      Object.keys(s.flow).map(Number).sort(function (a, b) { return a - b; }).forEach(function (h) {
        var q = s.flow[h], n = hs[h], don = recs[n.ri];
        if (s.kind === 'PROTECT') { r.protectedBySource[n.wh] = r6((r.protectedBySource[n.wh] || 0) + q); return; }
        r.inQty = r6(r.inQty + q); r.inBySource[n.wh] = r6((r.inBySource[n.wh] || 0) + q); r.inByTier[s.tier] = r6(r.inByTier[s.tier] + q);
        don.outQty = r6(don.outQty + q); don.outBySource[n.wh] = r6((don.outBySource[n.wh] || 0) + q);
        r.pieces.push({ tier: s.tier, donor: don, wh: n.wh, qty: q });
      });
    });

    var transfers = [];
    recs.forEach(function (r) {
      var agg = {};
      r.pieces.forEach(function (p) {
        var k = p.donor.demandKey + '|' + p.wh + '|' + p.tier;
        if (!agg[k]) { agg[k] = { masterSku: masterSku, sourceWarehouseId: p.wh, sourceCountry: pools[p.wh].sourceCountry, availableDate: pools[p.wh].availableDate,
          donorDemandKey: p.donor.demandKey, donorCompany: p.donor.company, receiverDemandKey: r.demandKey, receiverCompany: r.company,
          receiverTier: p.tier, qty: 0, reason: 'FACTORY_XCO_FINAL_RELEASE' }; transfers.push(agg[k]); }
        agg[k].qty = r6(agg[k].qty + p.qty);
      });
    });
    transfers.sort(function (a, b) { return cmp(a.receiverDemandKey, b.receiverDemandKey) || cmp(a.donorDemandKey, b.donorDemandKey) || cmp(a.sourceWarehouseId, b.sourceWarehouseId) || cmp(a.receiverTier, b.receiverTier); });

    // ---- finals + invariants (throw, never return a non-conserving result) -------------------------------------
    var sIn = 0, sOut = 0, sFinal = 0, sInitial = 0, physical = 0, perSrc = {}, sourceLedger = [];
    poolIds.forEach(function (wh) { physical = r6(physical + pools[wh].availableQty); perSrc[wh] = 0; });
    var outRecs = recs.map(function (r) {
      var fin = {}, finalQty = 0, releasableBySource = {};
      poolIds.forEach(function (wh) {
        var ini = r.initialBySource[wh] || 0, pr = r.protectedBySource[wh] || 0, o = r.outBySource[wh] || 0, iN = r.inBySource[wh] || 0, q = r6(ini - o + iN);
        if (q < -EPS) throw new RangeError('KMXCO: negative holding of "' + wh + '" for "' + r.demandKey + '"');
        if (q <= EPS) q = 0;
        if (q > 0) {
          if (!legal(wh, r.company)) throw fail('FACTORY_XCO_ILLEGAL_FINAL_SOURCE', '"' + r.demandKey + '" would hold "' + wh + '"');
          fin[wh] = q; finalQty = r6(finalQty + q); perSrc[wh] = r6(perSrc[wh] + q);
        }
        if (r6(ini - pr) > EPS) releasableBySource[wh] = r6(ini - pr);
        if (ini > 0 || iN > 0) sourceLedger.push({ masterSku: masterSku, sourceWarehouseId: wh, sourceCountry: pools[wh].sourceCountry, availableDate: pools[wh].availableDate,
          demandKey: r.demandKey, company: r.company, initialQty: ini, protectedQty: pr, releasableQty: r6(ini - pr), transferInQty: iN, transferOutQty: o, finalQty: q });
      });
      if (finalQty < r.protectedQty - EPS) throw new RangeError('KMXCO: donor "' + r.demandKey + '" below its protected T1..T3 need');
      var dsum = r6(r.deficitByTier.T1 + r.deficitByTier.T2 + r.deficitByTier.T3);
      if (r.inQty > dsum + EPS) throw new RangeError('KMXCO: receiver "' + r.demandKey + '" received above its deficit');
      if (r.inQty > 0 && r.outQty > 0) throw new RangeError('KMXCO: "' + r.demandKey + '" both donated and received');
      if (r.frozen && (r.inQty > 0 || r.outQty > 0)) throw new RangeError('KMXCO: frozen "' + r.demandKey + '" moved');
      sIn = r6(sIn + r.inQty); sOut = r6(sOut + r.outQty); sFinal = r6(sFinal + finalQty); sInitial = r6(sInitial + r.initialQty);
      return { demandKey: r.demandKey, company: r.company, allocationPriority: r.allocationPriority, frozen: r.frozen,
        overseasCoveredQty: r.overseasCoveredQty, netNeedByTier: r.netNeed,
        initialQty: r.initialQty, initialBySource: r.initialBySource, protectedQty: r.protectedQty, protectedBySource: r.protectedBySource,
        releasableQty: r6(r.initialQty - r.protectedQty), releasableBySource: releasableBySource,
        deficitByTier: r.deficitByTier, inQty: r.inQty, inBySource: r.inBySource, inByTier: r.inByTier, outQty: r.outQty, outBySource: r.outBySource,
        finalQty: finalQty, finalBySource: fin,
        remainingByTier: r.frozen ? null : fifo(r.netNeed, finalQty).remaining };   // UNCARTONIZED remaining new production per tier
    });
    if (Math.abs(sIn - sOut) > EPS) throw new RangeError('KMXCO: S in ' + sIn + ' != S out ' + sOut);
    poolIds.forEach(function (wh) { if (perSrc[wh] > pools[wh].availableQty + EPS) throw new RangeError('KMXCO: source "' + wh + '" used beyond available'); });
    if (sFinal > physical + EPS) throw new RangeError('KMXCO: final factory cover exceeds the physical pool');
    if (Math.abs(sFinal - sInitial) > EPS) throw new RangeError('KMXCO: final cover ' + sFinal + ' != first allocation ' + sInitial + ' (units created or lost)');
    sourceLedger.sort(function (a, b) { return cmp(a.sourceWarehouseId, b.sourceWarehouseId) || cmp(a.demandKey, b.demandKey); });
    issues.sort(function (a, b) { return cmp(a.code, b.code) || cmp(str(a.demandKey || a.warehouseId), str(b.demandKey || b.warehouseId)); });
    return { masterSku: masterSku, version: VERSION, receivers: outRecs, ledger: transfers, transfers: transfers, sourceLedger: sourceLedger, issues: issues,
      totals: { physicalAvailableQty: physical, initialQty: sInitial, finalQty: sFinal, inQty: sIn, outQty: sOut, unallocatedQty: r6(physical - sInitial) } };
  }

  return { releaseCrossCompanyFactorySurplus: releaseCrossCompanyFactorySurplus, VERSION: VERSION, PROTECTED_TIERS: PROTECTED_TIERS.slice(), TIERS: TIERS.slice() };
});
