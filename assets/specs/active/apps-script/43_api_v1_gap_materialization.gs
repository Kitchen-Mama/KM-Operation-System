




























var INV_GAP_TABLE_ = 'inventory_replenishment_gap';
var INV_GAP_HEADERS_ = ['company', 'country', 'marketplace', 'sku', 'calculation_status', 'calculation_date',
'd18_gap_qty', 'd18_suggested_qty', 'd30_gap_qty', 'd30_suggested_qty', 'd45_gap_qty', 'd45_suggested_qty',
'd90_gap_qty', 'd90_suggested_qty', 'note', 'calculated_at', 'updated_at'];

var OP_GAP_TABLE_ = 'order_planning_gap';




var OP_GAP_FACTORY_SNAPSHOT_COLS_ = ['factory_available_qty_snapshot', 'reallocation_in_qty_snapshot', 'reallocation_out_qty_snapshot'];
var OP_GAP_HEADERS_ = ['company', 'country', 'marketplace', 'sku', 'calculation_status', 'calculation_month',
't1_month', 't1_gap_qty', 't1_suggested_qty', 't2_month', 't2_gap_qty', 't2_suggested_qty',
't3_month', 't3_gap_qty', 't3_suggested_qty', 't4_month', 't4_gap_qty', 't4_suggested_qty',
'note', 'calculated_at', 'updated_at',
'factory_available_qty_snapshot', 'reallocation_in_qty_snapshot', 'reallocation_out_qty_snapshot'];






var GAP_MATERIALIZATION_HANDLER_VERSION_ = 'po-ongoing-timing-20261211';

var GAP_KEY_COLS_ = ['company', 'country', 'marketplace', 'sku'];
var GAP_MAX_SKUS_ = 5000;
var GAP_INV_WINDOWS_ = ['D18', 'D30', 'D45', 'D90'];
var GAP_OP_TIERS_ = ['T1', 'T2', 'T3', 'T4'];


function gapIsFiniteNum_(v) { return typeof v === 'number' && isFinite(v); }
function gapStr_(v) { return String(v === undefined || v === null ? '' : v).trim(); }

function gapNum_(v) { if (v === '' || v === null || v === undefined) return null; var n = Number(v); return isFinite(n) ? n : null; }
function gapTruthy_(v) { if (v === true) return true; var s = gapStr_(v).toLowerCase(); return s === 'true' || s === 'yes' || s === '1'; }





function gapOngoingIncompleteNote_(L) {
var a = L && L.ongoingAdmission;
if (!a || a.complete !== false) return null;
var open = (a.excluded || []).filter(function (x) { return x.code !== 'ONGOING_PO_DRAFT' && x.code !== 'ONGOING_UNALLOCATED_RESIDUAL'; });
var qty = 0, unknown = 0; open.forEach(function (x) { if (typeof x.qty === 'number' && isFinite(x.qty)) qty += x.qty; else unknown++; });
return 'ONGOING_INCOMPLETE: ' + open.length + ' PO line(s), ' + qty + ' unaccounted' + (unknown ? ' + ' + unknown + ' unreadable' : '') + ' ('
+ open.slice(0, 3).map(function (x) { return x.code + ' ' + x.line; }).join('; ') + (open.length > 3 ? '; ...' : '') + ')';
}

function gapCanonCountry_(v) { return (typeof KMCID !== 'undefined' && KMCID && typeof KMCID.canonicalCountryCode === 'function') ? KMCID.canonicalCountryCode(v) : gapStr_(v).toUpperCase(); }


function gapReceiverKey_(company, country, marketplace, sku) {
return (typeof KMMSA !== 'undefined' && KMMSA && typeof KMMSA.receiverKeyOf === 'function')
? KMMSA.receiverKeyOf({ company: company, country: country, marketplace: marketplace, sku: sku })
: [gapStr_(company), gapCanonCountry_(country), gapStr_(marketplace), gapStr_(sku)].join('||');
}


function gapReadObjects_(ss, name) {
var sh = ss.getSheetByName(name);
if (!sh || sh.getLastRow() < 2 || sh.getLastColumn() < 1) return [];
var vals = sh.getDataRange().getValues();
var hdr = vals[0].map(function (h) { return gapStr_(h); });
var out = [];
for (var r = 1; r < vals.length; r++) {
var o = {}; for (var c = 0; c < hdr.length; c++) o[hdr[c]] = vals[r][c];
if (name === 'order_planning_gap' && typeof gapOpFenceProductionBasis_ === 'function') gapOpFenceProductionBasis_(o);   // R12: every object read of order_planning_gap (OP_GAP_TABLE_) applies the old-writer fence (typeof: section-extracted test copies of this reader)
out.push(o);
}
return out;
}


function gapEnumerateScopes_(ss) {
var rows = gapReadObjects_(ss, 'marketplace_skus');
var seen = {}, out = [];
rows.forEach(function (r) {
var company = gapStr_(r.company), country = gapStr_(r.country), marketplace = gapStr_(r.marketplace);
if (!company || !country || !marketplace) return;
var k = company + '||' + country + '||' + marketplace;
if (seen[k]) return; seen[k] = 1;
out.push({ company: company, country: country, marketplace: marketplace });
});
return out;
}




// D5-V3-R5: flags a READY row carries in its note - a warehouse part not counted (share unknown) and arrival dates taken
// from the PLAN (estimated, not an ETA). Text only; quantities and status are unchanged.
function gapLineFlags_(lines, calc) {   // D5-V3-R5F (m-3): calc = 'INVENTORY' | 'ORDER_PLANNING' picks the per-calculation counted flag
var unk = [], plan = [], shm = [], dup = [], nct = [], rsp = [], inc = [], rcn = [], p3l = [], poDates = [], poOverdue = [], poT2 = [], poTransfer = [];   // + P3PL-2 r3   // D5-V3-R5G: + #4 / #11 / #12 / #15
(lines || []).forEach(function (L) {
(L && L.inventoryShareUnknown || []).forEach(function (u) { var w = gapNoteTok_(u && u.warehouseId); if (!w) return; var wr = w + '=' + (gapNoteTok_(u && u.reason) || 'UNKNOWN'); if (unk.indexOf(wr) === -1) unk.push(wr); });   // D5-V3-R5G: <warehouse>=<reason> (#6-10 distinguishable)
gapNoteWarnings_(L, calc, nct, rsp, inc, rcn);   // D5-V3-R5G
(L && L.ongoingTimingSources || []).forEach(function (d) {
var label = gapNoteTok_(d.incomingId) + '=' + gapNoteTok_(d.originalDate);
if (d.dateSource === 'PO_HEADER' && poDates.indexOf(label) < 0) poDates.push(label);
if (d.assumption === 'OVERDUE_CURRENT_MONTH_END') { var moved = label + '->' + gapNoteTok_(d.effectiveDate); if (poOverdue.indexOf(moved) < 0) poOverdue.push(moved); }
if (d.assumption === 'COMPLETION_NEXT_MONTH_T2_FLOOR') poT2.push(label+'->'+gapNoteTok_(d.effectiveDate)+':'+gapNoteNum_(d.qty));
if (d.allocationMode === 'SURPLUS_TRANSFER') poTransfer.push(gapNoteTok_(d.ownerCompany)+'->'+gapNoteTok_(L.company)+':'+gapNoteNum_(d.qty));
});
((L && L.shipmentDuplicates && L.shipmentDuplicates.identical) || []).forEach(function (d) { var id = gapNoteTok_(d && d.id); if (id && dup.indexOf(id) === -1) dup.push(id); });   // D5-V3-R5E (r5h: token)
(L && L.platformVia3pl || []).forEach(function (x) { var id3 = gapNoteTok_(x && (x.shipmentId || x.lineageKey)); if (!id3) return; var t3 = id3 + '=' + (Number(x && x.qty) || 0); if (p3l.indexOf(t3) === -1) p3l.push(t3); });   // P3PL-2 r3 (narrow)
(L && L.incomingDateSources || []).forEach(function (d) { if (d && d.dateSource === 'PLAN_DATE' && (calc === 'ORDER_PLANNING' ? d.countedOrderPlanning : (d.countedInventory !== undefined ? d.countedInventory : d.counted)) !== false) { var id = gapNoteTok_(d.shipmentId || d.lineageKey); if (id && plan.indexOf(id) === -1) plan.push(id); }
if (d && d.dateSource === 'ETA_MISSING') { var id2 = gapNoteTok_(d.shipmentId || d.lineageKey); if (id2 && shm.indexOf(id2) === -1) shm.push(id2); } });   // D5-V3-R5D
});
var otr = [], ofs = [], ofk = [], ofn = [], ovAny = false, fcAny = false;   // b4 + b5 Q1: ORDER_PLANNING only - the layers of the platform need
if (calc === 'ORDER_PLANNING') (lines || []).forEach(function (L) { ((L && L.monthlyProjection) || []).forEach(function (r) { if (!r || !r.tier) return; var ov = Number(r.overseasCoveredQty) || 0, fk = Number(r.factoryShipFromStockQty) || 0, tk = gapNoteTok_(r.tier);
  if (ov > 0) { ovAny = true; otr.push(tk + '=' + gapNoteNum_(ov)); } if (fk > 0) { fcAny = true; ofk.push(tk + '=' + gapNoteNum_(fk)); }
  if (typeof r.factoryShipQty === 'number' && isFinite(r.factoryShipQty)) ofs.push(tk + '=' + gapNoteNum_(r.factoryShipQty));
  if (typeof r.residualOrderNeedQty === 'number' && isFinite(r.residualOrderNeedQty)) ofn.push(tk + '=' + gapNoteNum_(r.residualOrderNeedQty)); }); });
var s = '';
if (poDates.length) s += ' | ONGOING_DATE_FROM_PO_HEADER: ' + gapNoteList_(poDates);
if (poOverdue.length) s += ' | ONGOING_OVERDUE_ASSUMED_CURRENT_MONTH_END (planning only, not received): ' + gapNoteList_(poOverdue);
if (poT2.length) s += ' | ONGOING_T2_FLOOR (planning only): ' + gapNoteList_(poT2);
if (poTransfer.length) s += ' | ONGOING_COMPANY_SURPLUS: ' + gapNoteList_(poTransfer);
if (unk.length) s += ' | WAREHOUSE_SHARE_UNKNOWN (not counted): ' + gapNoteList_(unk);
if (plan.length) s += ' | ARRIVAL_FROM_PLAN_DATE (estimated, not ETA): ' + gapNoteList_(plan);
if (shm.length) s += ' | SHIPPED_ETA_MISSING (not counted): ' + gapNoteList_(shm);
if (p3l.length) s += ' | PLATFORM_VIA_3PL_NOT_COUNTED (supply may be understated): ' + gapNoteList_(p3l);   // P3PL-2 r3: <shipment>=<held qty>
if (ovAny) s += ' | OVERSEAS_TRANSFER_SUGGESTED (FBA leg date unknown B-Q1 - not platform sellable): ' + gapNoteList_(otr);   // b4
if (ovAny || fcAny) s += ' | FACTORY_SHIP: ' + gapNoteList_(ofs) + (fcAny ? ' | FROM_FACTORY_STOCK (not platform sellable before arrival): ' + gapNoteList_(ofk) : '') + ' | NEW_PURCHASE (before carton rounding): ' + gapNoteList_(ofn);   // b5 Q1
if (dup.length) s += ' | SHIPMENT_DUPLICATE_ROWS (counted once): ' + gapNoteList_(dup);
if (nct.length) s += ' | NOT_COUNTED_THIS_CALC: ' + gapNoteList_(nct);   // D5-V3-R5G #4 (per calculation)
if (rsp.length) s += ' | INCOMING_RATIO_SPLIT (no lineage): ' + gapNoteList_(rsp);   // D5-V3-R5G #11
if (inc.length) s += ' | INCOMING_NOT_COUNTED: ' + gapNoteList_(inc);   // D5-V3-R5G #12
rcn.sort().slice(0, GAP_NOTE_LIST_MAX_).forEach(function (x) { s += ' | ' + x; });   // D5-V3-R5G #15 (one segment per warehouse part)
if (rcn.length > GAP_NOTE_LIST_MAX_) s += ' | RECON_MORE: ' + (rcn.length - GAP_NOTE_LIST_MAX_);
return s;
}
// D5-V3-R5G: the Gap note carries the contract warnings a normal user must see (#4, #6-10 reasons, #11, #12, #15) and the
// CALCULATION IDENTITY, so a note is never read as a newer calculation than it is. Grammar: docs/WARNING_CONTRACT.md delta 9.
// Text only - no new request, no new column, quantities and status unchanged. GAP_NOTE_MAX_ bounds the cell (the Sheets
// per-cell hard limit is 50,000 characters; 43_ had no limit of its own): whole segments past it are dropped AND counted.
var GAP_NOTE_MAX_ = 5000;
var GAP_NOTE_LIST_MAX_ = 10;
function gapNoteTok_(v) { return gapStr_(v).replace(/[^A-Za-z0-9_.#-]/g, '_'); }   // D5-V3-R5H: '@' replaced too (it only separates id@warehouse)
function gapNoteSite_(k) { return gapStr_(k).split('||').map(function (x) { return gapNoteTok_(x) || '-'; }).join('/'); }   // D5-V3-R5H: empty part -> '-'
function gapNoteNum_(n) { if (!(typeof n === 'number' && isFinite(n))) return '-'; var t = String(n); return /^-?[0-9]+([.][0-9]+)?$/.test(t) ? t : 'NUM_' + gapNoteTok_(t); }   // D5-V3-R5H
function gapNoteList_(arr) { var a = arr.slice().sort(); return a.slice(0, GAP_NOTE_LIST_MAX_).join(',') + (a.length > GAP_NOTE_LIST_MAX_ ? ',+' + (a.length - GAP_NOTE_LIST_MAX_) : ''); }
var GAP_NOTE_NOT_COUNTED_MODES_ = { LINEAGE_SITE_NOT_IN_POOL: 1, CROSS_COMPANY_LINEAGE: 1, CROSS_COMPANY_HEADER: 1, RATIO_UNKNOWN: 1, INCOMING_QTY_NOT_WHOLE: 1, INCOMING_QTY_TOO_LARGE: 1 };
// #15: RECON <warehouse> <STOCK|INCOMING> pool=<n> cnt=<site>:<n>+<site>:<n> rnd=<n> una=<n> nc=<n>[ ncr=<reason>:<n>,...] ok=<1|0>
function gapNoteRecon_(wh, part, r, shared) {
if (!r || typeof r !== 'object') return null;
var rnd = r.roundingRemainderQty || 0, una = r.unassignedQty || 0, nc = r.notCountedQty || 0;
if (part === 'INCOMING' && !(r.poolQty > 0)) return null;
if (!shared && !rnd && !una && !nc) return null;   // a sole-site warehouse that counted everything has no remainder to show
var cnt = (r.perSite || []).slice().sort(function (a, b) { return gapStr_(a.siteKey) < gapStr_(b.siteKey) ? -1 : 1; }).map(function (p) { return gapNoteSite_(p.siteKey) + ':' + gapNoteNum_(p.countedQty); }).join('+') || '-';
var ncr = [];
if (r.notCountedByReason) Object.keys(r.notCountedByReason).sort().forEach(function (k) { ncr.push((gapNoteTok_(k) || '-') + ':' + gapNoteNum_(r.notCountedByReason[k])); });
else if (r.notCountedReason && nc) ncr.push((gapNoteTok_(r.notCountedReason) || '-') + ':' + gapNoteNum_(nc));
return 'RECON ' + (gapNoteTok_(wh) || '-') + ' ' + part + ' pool=' + gapNoteNum_(r.poolQty) + ' cnt=' + cnt + ' rnd=' + gapNoteNum_(rnd) + ' una=' + gapNoteNum_(una) + ' nc=' + gapNoteNum_(nc) + (ncr.length ? ' ncr=' + ncr.join(',') : '') + ' ok=' + (r.reconciled === false ? 0 : 1);
}
function gapNoteWarnings_(L, calc, nct, rsp, inc, rcn) {
if (!L) return;
function add(a, x) { if (x && a.indexOf(x) === -1) a.push(x); }
// #4: a dated entry this calculation did NOT use (Inventory: D90; Order Planning: end of T4) - per-calculation flags only
(L.incomingDateSources || []).forEach(function (d) {
if (!d || (d.dateSource !== 'ETA' && d.dateSource !== 'PLAN_DATE')) return;
var op = calc === 'ORDER_PLANNING';
var cf = op ? d.countedOrderPlanning : (d.countedInventory !== undefined ? d.countedInventory : d.counted);
if (cf !== false) return;
var inSet = op ? d.inOrderPlanningSet : d.inSupplySet, end = op ? d.orderPlanningHorizonEnd : d.inventoryHorizonEnd;
add(nct, (gapNoteTok_(d.shipmentId || d.lineageKey) || '-') + '=' + (inSet === false ? 'NOT_IN_SET' : ('AFTER_' + (gapNoteTok_(end) || 'HORIZON'))));
});
(L.incomingAttribution || []).forEach(function (e) {
if (!e) return;
var id = (gapNoteTok_(e.incomingId) || '-') + '@' + (gapNoteTok_(e.warehouseId) || '-');   // D5-V3-R5H
if (e.mode === 'RATIO') add(rsp, id + '=' + gapNoteNum_(e.countedForThisSite) + '/' + gapNoteNum_(e.qty));   // #11
else if (GAP_NOTE_NOT_COUNTED_MODES_[e.mode]) add(inc, id + '=' + gapNoteTok_(e.mode) + ':' + gapNoteNum_(e.qty));   // #12
});
(L.inventoryShareReconciliation || []).forEach(function (x) {   // #15
if (!x) return;
var shared = (x.linkedSites || 1) > 1;
add(rcn, gapNoteRecon_(x.warehouseId, 'STOCK', x.stock, shared));
add(rcn, gapNoteRecon_(x.warehouseId, 'INCOMING', x.incoming, shared));
});
}
// Identity (ALWAYS the last segment of every READY and BLOCKED note):
//   CALC D=<calculation date, Asia/Taipei> AT=<run timestamp = calculated_at, T-separated> TZ=<zone of AT> [RUN=<run id>]
function gapNoteIdentity_(calcDate, ts, runId, tz) {
return 'CALC D=' + (gapNoteTok_(calcDate) || '-') + ' AT=' + (gapStr_(ts) ? gapStr_(ts).replace(' ', 'T').replace(/[^0-9T:-]/g, '_') : '-') + ' TZ=' + (gapStr_(tz).replace(/[^A-Za-z0-9_+/-]/g, '_') || '-') + (gapStr_(runId) ? ' RUN=' + gapNoteTok_(runId) : '');
}
function gapNoteTz_(io) { try { return (io && typeof io.tz === 'function') ? io.tz() : ''; } catch (e) { return ''; } }
// D5-V3-R5H: a BLOCKED / non-READY note is ONE reason segment. Its leading reason code (what gapBlockedReasonKey_ reads)
// is kept byte-identical; in the data part after it every '|' becomes '/', CR / LF / TAB become a space, and 'CALC D='
// becomes 'CALC_D=' - so a data value can never open a new segment or look like the identity.
function gapNoteReason_(note) {
var t = String(note == null ? '' : note), m = /^[A-Z][A-Z0-9_]{2,}/.exec(t), code = m ? m[0] : '', rest = t.slice(code.length);
[13, 10, 9].forEach(function (c) { rest = rest.split(String.fromCharCode(c)).join(' '); });
return code + rest.split('|').join('/').split('CALC D=').join('CALC_D=');
}
// The identity is ALWAYS the last segment and is never truncated; the first segment (status / blocked reason) is kept.
// D5-V3-R5H: a segment that does not fit is dropped and counted, LATER segments that still fit are kept (order unchanged).
function gapNoteFinalize_(note, identity, isReason) {
var segs = isReason ? [gapNoteReason_(note)] : String(note == null ? '' : note).split(' | ').map(function (x) { return x.split('CALC D=').join('CALC_D='); });
// Keep the historical warning budget unchanged. Complete evidence is a separate bounded
// segment; never truncate its JSON or let it displace a warning / final run identity.
var proofs = isReason ? [] : segs.slice(1).filter(function (s) { return s.indexOf('GAP_TRACE_V1:') === 0; });
segs = segs.filter(function (s, i) { return i === 0 || s.indexOf('GAP_TRACE_V1:') !== 0; });
var tail = ' | ' + identity, out = segs[0], dropped = 0, room = GAP_NOTE_MAX_ - tail.length - 32;
if (out.length > room) out = out.slice(0, room - 3) + '...';
for (var i = 1; i < segs.length; i++) { var add = ' | ' + segs[i]; if (out.length + add.length <= room) out += add; else dropped++; }
if (dropped) out += ' | NOTE_TRUNCATED: ' + dropped;
if (proofs.length === 1 && proofs[0].length < 40000 && out.length + proofs[0].length + tail.length + 3 < 45000) out += ' | ' + proofs[0];
return out + tail;
}
function gapSkippedReason_(lines) {
if (!lines || !lines.length) return '';
var reason = lines[0] && lines[0].blockedReason;
return /^(SKU_INACTIVE|LIKE_NEW_NOT_PLANNED|FORECAST_YEAR_NOT_CONFIGURED:\d{4})$/.test(reason || '') && lines.every(function (l) {
return l && l.skipped === true && l.blockedReason === reason;
}) ? reason : '';
}
function gapInvMapFromLines_(lines, scope, sku, calcDate) {
var base = {
company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku,
calculation_status: 'READY', calculation_date: calcDate || '',
d18_gap_qty: null, d18_suggested_qty: null, d30_gap_qty: null, d30_suggested_qty: null,
d45_gap_qty: null, d45_suggested_qty: null, d90_gap_qty: null, d90_suggested_qty: null, note: ''
};
if (!lines || !lines.length) { base.calculation_status = 'BLOCKED'; base.note = 'RECOMMENDATION_LINE_NOT_FOUND'; return base; }
var skippedReason = gapSkippedReason_(lines);
if (skippedReason) {
base.calculation_status = 'SKIPPED'; base.note = skippedReason; return base;
}
var acc = { D18: { g: 0, s: 0 }, D30: { g: 0, s: 0 }, D45: { g: 0, s: 0 }, D90: { g: 0, s: 0 } };
var blockedReason = null, ongoingWarnings = [];
for (var i = 0; i < lines.length && !blockedReason; i++) {
var L = lines[i];
if (L && L.blocked) { blockedReason = gapBlockedNote_(lines, i); break; }
// Inventory uses the existing horizons; undated ongoing supply stays excluded, not a row-level block.
// Order Planning retains its incomplete-ongoing protection in gapOpMapFromLines_.
var ongoingNote = gapOngoingIncompleteNote_(L);
if (ongoingNote && ongoingWarnings.indexOf(ongoingNote) === -1) ongoingWarnings.push(ongoingNote);
var hz = L && L.horizons;



if (!hz || !hz.length) { blockedReason = gapStr_(L && L.horizonsBlockedReason) || 'HORIZONS_NOT_AVAILABLE'; break; }
var byW = {}; hz.forEach(function (h) { if (h && h.windowCode) byW[h.windowCode] = h; });
for (var w = 0; w < GAP_INV_WINDOWS_.length; w++) {
var wc = GAP_INV_WINDOWS_[w], h = byW[wc];
if (!h || !gapIsFiniteNum_(h.gapQty) || !gapIsFiniteNum_(h.suggestedOrderQty)) { blockedReason = 'HORIZON_WINDOW_MISSING:' + wc; break; }
acc[wc].g += h.gapQty; acc[wc].s += h.suggestedOrderQty;
}
}
if (blockedReason) { base.calculation_status = 'BLOCKED'; base.note = blockedReason; return base; }
base.d18_gap_qty = acc.D18.g; base.d18_suggested_qty = acc.D18.s;
base.d30_gap_qty = acc.D30.g; base.d30_suggested_qty = acc.D30.s;
base.d45_gap_qty = acc.D45.g; base.d45_suggested_qty = acc.D45.s;
base.d90_gap_qty = acc.D90.g; base.d90_suggested_qty = acc.D90.s;
var anyGap = acc.D18.g > 0 || acc.D30.g > 0 || acc.D45.g > 0 || acc.D90.g > 0;
base.note = !anyGap ? 'No shortage' : ((acc.D18.g > 0 || acc.D30.g > 0) ? 'Shortage within 30 days' : 'Replenishment required');
ongoingWarnings.forEach(function (n) { base.note += ' | WARNING: ' + gapNoteReason_(n) + '; excluded ongoing quantity not counted, suggested quantity may be overstated'; });
base.note += gapLineFlags_(lines, 'INVENTORY');   // D5-V3-R5
return base;
}




function gapOpMapFromLines_(lines, scope, sku, calcMonth) {
var base = {
company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku,
calculation_status: 'READY', calculation_month: calcMonth || '',
t1_month: '', t1_gap_qty: null, t1_suggested_qty: null, t2_month: '', t2_gap_qty: null, t2_suggested_qty: null,
t3_month: '', t3_gap_qty: null, t3_suggested_qty: null, t4_month: '', t4_gap_qty: null, t4_suggested_qty: null, note: '',

factory_available_qty_snapshot: null, reallocation_in_qty_snapshot: null, reallocation_out_qty_snapshot: null
};
// R11: a BLOCKED row blanks the optional merged-production columns too (an approved sheet must not keep a stale READY ledger).
(typeof OP_GAP_MERGED_PRODUCTION_COLS_ !== 'undefined' ? OP_GAP_MERGED_PRODUCTION_COLS_ : []).forEach(function (c) { base[c] = (c === 'production_basis') ? '' : null; });
if (!lines || !lines.length) { base.calculation_status = 'BLOCKED'; base.note = 'RECOMMENDATION_LINE_NOT_FOUND'; return base; }
var skippedReason = gapSkippedReason_(lines);
if (skippedReason) { base.calculation_status = 'SKIPPED'; base.note = skippedReason; return base; }


var fsr = null; for (var fx = 0; fx < lines.length; fx++) { if (lines[fx] && lines[fx].factorySurplusReallocation) { fsr = lines[fx].factorySurplusReallocation; break; } }
var tiers = { T1: { m: '', g: 0, s: 0, seen: false }, T2: { m: '', g: 0, s: 0, seen: false }, T3: { m: '', g: 0, s: 0, seen: false }, T4: { m: '', g: 0, s: 0, seen: false } };
var mpl = { T1: { n: 0, u: 0, c: 0, ok: true }, T2: { n: 0, u: 0, c: 0, ok: true }, T3: { n: 0, u: 0, c: 0, ok: true }, T4: { n: 0, u: 0, c: 0, ok: true } };   // R11 merged-production ledger
var demand = { T1: 0, T2: 0, T3: 0, T4: 0 }, demandKnown = { T1: true, T2: true, T3: true, T4: true };
var mpBasis = null, mpUpc = null, mpOk = true;
var blockedReason = null;
for (var i = 0; i < lines.length && !blockedReason; i++) {
var L = lines[i];
if (L && L.blocked) { blockedReason = gapBlockedNote_(lines, i); break; }
if ((blockedReason = gapOngoingIncompleteNote_(L))) break;
var mp = L && L.monthlyProjection;
if (!mp || !mp.length) { blockedReason = 'MONTHLY_PROJECTION_NOT_AVAILABLE'; break; }
for (var t = 0; t < mp.length && !blockedReason; t++) {
var row = mp[t], k = row && row.tier;
if (!k || !tiers[k]) continue;
if (!gapIsFiniteNum_(row.remainingGapQty) || !gapIsFiniteNum_(row.suggestedOrderQty)) { blockedReason = 'TIER_VALUE_MISSING:' + k; break; }
tiers[k].m = gapStr_(row.month); tiers[k].g += row.remainingGapQty; tiers[k].s += row.suggestedOrderQty; tiers[k].seen = true;
if (gapIsFiniteNum_(row.demandQty) && row.demandQty >= 0) demand[k] += row.demandQty; else demandKnown[k] = false;
// R11: each LINE was batched on its own (one carton group) by 42_/KMCALC; lines are summed here, never re-rounded or merged.
if (gapIsFiniteNum_(row.newProductionNeedQty) && gapIsFiniteNum_(row.periodUseQty) && gapIsFiniteNum_(row.carryOutQty)) { mpl[k].n += row.newProductionNeedQty; mpl[k].u += row.periodUseQty; mpl[k].c += row.carryOutQty; } else mpl[k].ok = false;
var lb = gapStr_(row.productionBasis), lu = gapIsFiniteNum_(row.productionUnitsPerCarton) ? row.productionUnitsPerCarton : null;
if (!lb || lu === null) mpOk = false;
else if (mpBasis === null) { mpBasis = lb; mpUpc = lu; }
else if (lb !== mpBasis || lu !== mpUpc) mpOk = false;   // mixed carton groups / bases in one row: no basis claimed
}
}
if (!blockedReason) { for (var q = 0; q < GAP_OP_TIERS_.length; q++) { if (!tiers[GAP_OP_TIERS_[q]].seen) { blockedReason = 'TIER_MISSING:' + GAP_OP_TIERS_[q]; break; } } }
if (blockedReason) { base.calculation_status = 'BLOCKED'; base.note = blockedReason; return base; }
base.t1_month = tiers.T1.m; base.t1_gap_qty = tiers.T1.g; base.t1_suggested_qty = tiers.T1.s;
base.t2_month = tiers.T2.m; base.t2_gap_qty = tiers.T2.g; base.t2_suggested_qty = tiers.T2.s;
base.t3_month = tiers.T3.m; base.t3_gap_qty = tiers.T3.g; base.t3_suggested_qty = tiers.T3.s;
base.t4_month = tiers.T4.m; base.t4_gap_qty = tiers.T4.g; base.t4_suggested_qty = tiers.T4.s;
// R11 merged production (contract columns, OPTIONAL on the sheet). tN_suggested_qty above is the production BATCH of the period.
var mpAll = mpOk && mpBasis !== null && GAP_OP_TIERS_.every(function (tk) { return mpl[tk].ok; });
base.production_basis = mpAll ? mpBasis : '';
base.production_units_per_carton = mpAll ? mpUpc : null;
GAP_OP_TIERS_.forEach(function (tk) { var lc = tk.toLowerCase(), o = mpl[tk];
base[lc + '_demand_qty'] = demandKnown[tk] ? demand[tk] : null;
base[lc + '_new_production_need_qty'] = o.ok ? o.n : null; base[lc + '_period_use_qty'] = o.ok ? o.u : null; base[lc + '_carry_out_qty'] = o.ok ? o.c : null; });
var anyGap = tiers.T1.g > 0 || tiers.T2.g > 0 || tiers.T3.g > 0 || tiers.T4.g > 0;
base.note = anyGap ? 'Order need' : 'No order need';
if (mpAll && typeof OP_GAP_PRODUCTION_BASIS_NOTE_ === 'string') base.note += ' | ' + OP_GAP_PRODUCTION_BASIS_NOTE_;   // R12: the row-level writer marker (read fence, gapOpFenceProductionBasis_)
base.note += gapLineFlags_(lines, 'ORDER_PLANNING');   // D5-V3-R5

if (fsr) {
var fsrNum = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
base.factory_available_qty_snapshot = fsrNum(fsr.factoryAvailableQtySnapshot);
base.reallocation_in_qty_snapshot = fsrNum(fsr.reallocationInQtySnapshot);
base.reallocation_out_qty_snapshot = fsrNum(fsr.reallocationOutQtySnapshot);
}
// Optional evidence lives in the existing note cell; no sheet migration. Oversize or missing
// evidence leaves a valid calculation intact, but cannot claim a complete explanation.
if (lines.every(function (l) { return l && l.gapEvidence; })) {
var proof = { version: 1, company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku, calculationMonth: calcMonth, parts: lines.map(function (l) { return l.gapEvidence; }) };
var proofText = ' | GAP_TRACE_V1:' + encodeURIComponent(JSON.stringify(proof));
if (base.note.length + proofText.length < 40000) base.note += proofText;
}
return base;
}




function gapUpsertByKey_(sheet, rowObj) {
var lastCol = sheet.getLastColumn();
var hdr = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return gapStr_(h); });
// R12: a MERGED_BATCH_V1 row is written only into a complete manifest (per-row guard behind the run preflight); a row without a
// basis (BLOCKED, Inventory) is not affected.
if (rowObj && gapStr_(rowObj.production_basis) && typeof gapOpMergedSchemaPreflight_ === 'function') { var pfRow_ = gapOpMergedSchemaPreflight_(hdr); if (!pfRow_.ok) throw gapOpSchemaError_(pfRow_); }
var colIdx = {}; for (var i = 0; i < hdr.length; i++) colIdx[hdr[i]] = i;
function cell(v) { return (v === null || v === undefined) ? '' : v; }
function buildArr(existing) {
var arr = [];
for (var c = 0; c < hdr.length; c++) arr.push(existing ? existing[c] : '');
for (var key in rowObj) { if (Object.prototype.hasOwnProperty.call(rowObj, key) && colIdx[key] !== undefined) arr[colIdx[key]] = cell(rowObj[key]); }
return arr;
}
var lastRow = sheet.getLastRow();
if (lastRow >= 2) {
var data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
for (var r = 0; r < data.length; r++) {
var match = true;
for (var kk = 0; kk < GAP_KEY_COLS_.length; kk++) { var kc = GAP_KEY_COLS_[kk]; if (gapStr_(data[r][colIdx[kc]]) !== gapStr_(rowObj[kc])) { match = false; break; } }
if (match) { sheet.getRange(2 + r, 1, 1, lastCol).setValues([buildArr(data[r])]); return 'update'; }
}
}
sheet.appendRow(buildArr(null));
return 'insert';
}

// Read the result index once per conserved slice. Patch owned columns only, so custom columns and formulas survive.
function gapUpsertRowsByKey_(sheet, rows) {
if (!rows.length) return;
var width = sheet.getLastColumn(), height = sheet.getLastRow();
var hdr = sheet.getRange(1, 1, 1, width).getValues()[0].map(gapStr_);
var cols = {}, index = {}, plans = {}, next = Math.max(2, height + 1);
hdr.forEach(function (h, i) { if (h) cols[h] = i; });
GAP_KEY_COLS_.forEach(function (k) { if (cols[k] === undefined) throw new Error('GAP_RESULT_KEY_COLUMN_MISSING:' + k); });
function key(r) { return JSON.stringify(GAP_KEY_COLS_.map(function (k) { return gapStr_(r[k]); })); }
var existing = height >= 2 ? sheet.getRange(2, 1, height - 1, width).getValues() : [];
existing.forEach(function (r, i) {
var obj = {}; GAP_KEY_COLS_.forEach(function (k) { obj[k] = r[cols[k]]; });
if (GAP_KEY_COLS_.every(function (k) { return !gapStr_(obj[k]); })) return;
var id = key(obj); if (index[id]) throw new Error('GAP_RESULT_KEY_DUPLICATE:' + id); index[id] = i + 2;
});
rows.forEach(function (r) {
if (r.production_basis) { var pf = gapOpMergedSchemaPreflight_(hdr); if (!pf.ok) throw gapOpSchemaError_(pf); }
var id = key(r), target = index[id] || (index[id] = next++), values = plans[target] || (plans[target] = {});
Object.keys(r).forEach(function (k) { if (cols[k] !== undefined) values[cols[k]] = r[k] == null ? '' : r[k]; });
});
if (typeof sheet.getMaxRows === 'function' && next - 1 > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), next - 1 - sheet.getMaxRows());
var groups = {};
Object.keys(plans).map(Number).sort(function (a, b) { return a - b; }).forEach(function (r) {
var cs = Object.keys(plans[r]).map(Number).sort(function (a, b) { return a - b; });
for (var i = 0; i < cs.length;) {
var start = cs[i], end = start; while (++i < cs.length && cs[i] === end + 1) end = cs[i];
var g = start + ':' + end; (groups[g] = groups[g] || []).push({ row: r, values: cs.filter(function (c) { return c >= start && c <= end; }).map(function (c) { return plans[r][c]; }) });
}
});
Object.keys(groups).forEach(function (g) {
var col = Number(g.split(':')[0]), rs = groups[g];
for (var i = 0; i < rs.length;) {
var start = i, block = [rs[i].values]; while (++i < rs.length && rs[i].row === rs[i - 1].row + 1) block.push(rs[i].values);
sheet.getRange(rs[start].row, col + 1, block.length, block[0].length).setValues(block);
}
});
}











var GAP_CALC_TZ_ = 'Asia/Taipei';
var GAP_CALC_UTC_OFFSET_MIN_ = 480;
function gapCalcLeap_(y) { return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0); }
function gapCalcDaysInMonth_(y, m) { return [31, gapCalcLeap_(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
function gapCalcYmdValid_(ymd) {
ymd = String(ymd == null ? '' : ymd);
if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(ymd)) return false;
return +ymd.slice(8, 10) <= gapCalcDaysInMonth_(+ymd.slice(0, 4), +ymd.slice(5, 7));
}

function gapCalcTaipeiYmd_(epochMs) {
var d = new Date(epochMs + GAP_CALC_UTC_OFFSET_MIN_ * 60000);
var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}

function gapCalcPrevYmd_(ymd) {
var y = +ymd.slice(0, 4), m = +ymd.slice(5, 7), d = +ymd.slice(8, 10);
d -= 1; if (d < 1) { m -= 1; if (m < 1) { m = 12; y -= 1; } d = gapCalcDaysInMonth_(y, m); }
return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
}

function gapCalcContextForJob_(jobType, execYmd) {
if (!gapCalcYmdValid_(execYmd)) return { ok: false, code: 'CALCULATION_CONTEXT_DATE_INVALID', message: 'execution Asia/Taipei date invalid: ' + execYmd };
var calcDate = (String(jobType) === 'ORDER_PLANNING') ? gapCalcPrevYmd_(execYmd) : execYmd;
var calcMonth = calcDate.slice(0, 7);
return { ok: true, jobType: String(jobType), calculationDate: calcDate, calculationMonth: calcMonth, planningCycle: 'RECO-' + calcMonth, timezone: GAP_CALC_TZ_ };
}
function gapCalcNowMs_() { return new Date().getTime(); }

function gapCalcResolveContext_(jobType, nowMs) {
var instant = nowMs != null ? nowMs : gapCalcNowMs_();
var ctx = gapCalcContextForJob_(jobType, gapCalcTaipeiYmd_(instant));
ctx.instantMs = instant;
return ctx;
}





function gapMaterializationDefaultIo_(calcContext) {
var _ss = null;
var _preRead = null;
var _poCache = {};
var _dailyWarehouseCache = {};
var ctx = (calcContext && calcContext.ok) ? calcContext : null, api;







function preReadSnapshots_(ss) {
if (!_preRead) _preRead = KMPS.readCanonicalSnapshots(ss, null);
return _preRead;
}
api = {
now: function () { return new Date(); },
tz: function () { try { return Session.getScriptTimeZone(); } catch (e) { return 'UTC'; } },
calcContext: ctx,
ongoingFingerprint: function (ss) {
var read = { snapshots: preReadSnapshots_(ss).snapshots, __poCache:_poCache, __poHeaderSs:ss };
return gapOpOngoingFingerprint_(read);
},
openTarget: function () {
if (_ss) return _ss;
var id = prodExpectedDbId_();
if (!id) throw prodSchemaError_('WRONG_SPREADSHEET_TARGET', '', null);
var ss = SpreadsheetApp.openById(id);
prodAssertDbTarget_(ss, id);
_ss = ss; return ss;
},



workspaceGet: function (body, sharedSs, internalOptions) {
if (api.expectedOngoingFingerprint && api.ongoingFingerprint(sharedSs) !== api.expectedOngoingFingerprint) throw new Error('ONGOING_INPUT_DRIFT');
var recoIo = recommendationWorkspaceDefaultIo_();
if (internalOptions && Array.isArray(internalOptions.skuAllowlist)) recoIo.skuAllowlist = internalOptions.skuAllowlist.slice();
recoIo.openTarget = function () { return sharedSs; };
// Order Planning must not inherit the interactive Inventory daily policy.
if (ctx) recoIo.inventoryContextForScope = ctx.jobType === 'INVENTORY'
? function (scope) { return recoWsSiteInventoryContext_(ctx, scope); } : null;



if (typeof KMPS !== 'undefined' && KMPS && typeof KMPS.readCanonicalSnapshots === 'function') {
var pre = preReadSnapshots_(sharedSs);


recoIo.readCanonicalSnapshots = function () { return { snapshots: pre.snapshots, issues: pre.issues, __poCache: _poCache, __dailyWarehouseCache: _dailyWarehouseCache }; };
}
if (ctx) {
recoIo.configDate = function () { return ctx.calculationDate; };
recoIo.configMonth = function () { return ctx.calculationMonth; };
}
return handleRecommendationWorkspaceGet_(body, recoIo);
}
};
return api;
}

function gapOpOngoingFingerprint_(read) {
if (!recoWsRows_(read,'purchaseOrderLines').length) return 'NO_ONGOING_ROWS';
var facts = Object.keys(read.snapshots || {}).sort().map(function (key) { return [key,read.snapshots[key]]; });
facts.push(['verifiedPoHeaders',recoWsPoHeaders_(read)]);
if (typeof warehouseAllocationSnapshot_ === 'function') facts.push(['propertyWarehouseRules',warehouseAllocationSnapshot_()]);
facts.push(['propertyInventoryShares',recoWsReadInventoryShares_()]);
return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(facts),Utilities.Charset.UTF_8)
.map(function (b) { return ('0'+((b+256)%256).toString(16)).slice(-2); }).join('');
}

function gapBatchTimestamp_(io) {
try { return Utilities.formatDate(io.now(), io.tz(), 'yyyy-MM-dd HH:mm:ss'); } catch (e) { return ''; }
}
function gapBatchEnvelope_(ok, data, errorToken, message) {

var meta = { gapMaterializationHandlerVersion: GAP_MATERIALIZATION_HANDLER_VERSION_ };
return ok ? { success: true, data: data, meta: meta, errors: [] }
: { success: false, data: null, meta: meta, errors: [{ code: errorToken || 'GAP_BATCH_ERROR', message: message || errorToken || 'gap batch error', details: null }] };
}





var gapRunSeq_ = 0;
function gapRunId_(product, io) {
var p = (product === 'INVENTORY') ? 'INV' : ((product === 'ORDER_PLANNING') ? 'OP' : gapStr_(product) || 'GAP');
var ts = (gapBatchTimestamp_(io) || '').replace(/-/g, '').replace(/:/g, '').replace(' ', 'T');
gapRunSeq_ = (gapRunSeq_ + 1) % 10000;
return 'GAP-' + p + '-' + ts + '-' + ('000' + gapRunSeq_).slice(-4);
}









function gapBlockedReasonKey_(note) { var m = /^[A-Z][A-Z0-9_]{2,}/.exec(String(note == null ? '' : note).trim()); return m ? m[0] : 'BLOCKED'; }
function gapTallyBlocked_(acc, note) { var r = acc.blockedReasons = acc.blockedReasons || {}, k = gapBlockedReasonKey_(note); if (!(k in r) && Object.keys(r).length >= 8) k = 'OTHER'; r[k] = (r[k] || 0) + 1; }
function gapProcessScopeSlice_(scopes, io, sheet, cfg, runId) {   // D5-V3-R5G: runId optional (46_ job slices pass none)
var pendingRows = [];
var acc = { scopesCalculated: 0, written: 0, ready: 0, blocked: 0, skipped: 0, errors: 0, calculationAuthority: null, scopeErrors: [], calculatedAt: null };
var ts = gapBatchTimestamp_(io);
acc.calculatedAt = ts;
var ss = io.openTarget();
for (var s = 0; s < scopes.length; s++) {
var scope = scopes[s];
var reqBody = { requestId: 'GAP-' + cfg.product + '-' + (scope.company + '/' + scope.country + '/' + scope.marketplace), payload: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace }, pagination: { page: 1, size: GAP_MAX_SKUS_ } } };
var env;
try { env = gapWorkspaceGetAll_(io, reqBody, ss); } catch (e) { env = null; }
if (!env || env.success !== true) {
acc.errors++;
acc.scopeErrors.push(gapScopeError_(scope.company + '/' + scope.country + '/' + scope.marketplace, env));
continue;
}
acc.scopesCalculated++;
var meta = env.meta || {};
var calcAuthority = cfg.product === 'INVENTORY' ? (meta.calculationDate || '') : (meta.calculationMonth || '');
if (acc.calculationAuthority == null && calcAuthority) acc.calculationAuthority = calcAuthority;
var lines = (env.data && env.data.lines) ? env.data.lines : [];
var bySku = {}; lines.forEach(function (L) { var k = gapStr_(L.sku); if (!k) return; (bySku[k] = bySku[k] || []).push(L); });
for (var sku in bySku) {
if (!Object.prototype.hasOwnProperty.call(bySku, sku)) continue;
var row = cfg.map(bySku[sku], scope, sku, calcAuthority);
row.calculated_at = ts;
row.updated_at = ts;
var identity = gapNoteIdentity_(meta.calculationDate || (cfg.product === 'INVENTORY' ? calcAuthority : ''), ts, runId, gapNoteTz_(io));
// Keep the formula marker in the non-truncatable identity. AT/TZ still describe the stored run timestamp.
if (cfg.product === 'INVENTORY' && meta.horizonFormula === 'SITE_DAILY_V2') identity += ' FORMULA=SITE_DAILY_V2 SITE_TZ=' + (meta.siteTimeZone || '-');
if (cfg.product === 'INVENTORY' && meta.warehouseAllocationVersion === 'DAILY_3PL_V1') identity += ' ALLOC=DAILY_3PL_V1';
if (cfg.product === 'INVENTORY' && meta.warehouseAllocationVersion === 'WAREHOUSE_STOCK_18D_FC_V1') identity += ' ALLOC=WAREHOUSE_STOCK_18D_FC_V1';
if (cfg.product === 'INVENTORY' && meta.missingForecastPolicy === 'ZERO_FOR_SITE_DAILY') identity += ' FC_MISSING=ZERO';
if (cfg.product === 'INVENTORY' && meta.warehouseConditionPolicy === 'MARKETPLACE_SKU_CONDITION_V2') identity += ' CONDITION=MPSKU_V2';
row.note = gapNoteFinalize_(row.note, identity, row.calculation_status !== 'READY');
pendingRows.push(row);
acc.written++;
if (row.calculation_status === 'READY') acc.ready++;
else if (row.calculation_status === 'BLOCKED') { acc.blocked++; gapTallyBlocked_(acc, row.note); }
else if (row.calculation_status === 'SKIPPED') acc.skipped++;
else acc.errors++;
}
}
if (typeof io.assertCanWrite === 'function') io.assertCanWrite();
gapUpsertRowsByKey_(sheet, pendingRows);
return acc;
}

function gapRunBatch_(body, io, cfg) {
io = io || gapMaterializationDefaultIo_();
try {
var startedAt = gapBatchTimestamp_(io);
var runId = gapRunId_(cfg.product, io);
var ss = io.openTarget();
var sheet = prodRequireSheet_(ss, cfg.table, cfg.headers);
var scopes = io.enumerateScopes ? io.enumerateScopes(ss) : gapEnumerateScopes_(ss);
var acc = gapProcessScopeSlice_(scopes, io, sheet, cfg, runId);

var summary = { product: cfg.product, materializationRunId: runId, startedAt: startedAt, finishedAt: acc.calculatedAt,
calculationAuthority: acc.calculationAuthority, totalScopes: scopes.length, scopesCalculated: acc.scopesCalculated,
ready: acc.ready, blocked: acc.blocked, skipped: acc.skipped, errors: acc.errors, written: acc.written, calculatedAt: acc.calculatedAt, scopeErrors: acc.scopeErrors };
return gapBatchEnvelope_(true, summary);
} catch (e) {
var token = (e && e.safetyToken) ? e.safetyToken : (e && e.schemaStatus) ? e.schemaStatus : 'GAP_BATCH_ERROR';
return gapBatchEnvelope_(false, null, token, e && e.message ? String(e.message) : String(e));
}
}



















// b4 Q2 default (a), INTERIM until the ABC cut (B7r3 bucket c): hold a 3PL that serves a non-platform site.
var GAP_OP_POOL_INTERIM_SHARED_HOLD_ = true;
function gapOvDay_(v) { if (v === null || v === undefined || v === '') return ''; if (Object.prototype.toString.call(v) === '[object Date]') { if (!isFinite(v.getTime())) return '';
  try { return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch (e) { return v.toISOString().slice(0, 10); } }
  var s = gapStr_(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''; }
// The 3PLs that any allocation rule (any status: fail closed) links to a site whose marketplaces.fulfillment_model is not platform_fulfilled
// (self_fulfilled, blank, unknown, or no marketplace row). b6 (Oracle M1, Owner 2026-11-21: hybrid follows the SKU's actual mode): a HYBRID site's
// links are kept per site in hybridByWh and resolved per SKU by gapOpSelfLinkFor_ (marketplace_skus modes in mskModes). Rules: 50_ warehouseAllocationSnapshot_ (the Script Property owner) when
// deployed, else the replenishment_demand_allocation_rules sheet. A read failure holds every 3PL pool (ALLOCATION_RULES_UNREADABLE).
function gapOpSelfLinkedWarehouses_(ss, calculationMonth) {
var out = { byWh: {}, byWhKeys: {}, unreadable: false, hybridByWh: {}, mskModes: {}, mskUnreadable: false, listingRows: null, forecastRows: null, calculationMonth: calculationMonth || '' };
try { if (ss.getSheetByName('marketplace_skus')) out.listingRows = gapReadObjects_(ss, 'marketplace_skus'); } catch (eL) {}
try { if (ss.getSheetByName('fc_regular_forecast')) out.forecastRows = gapReadObjects_(ss, 'fc_regular_forecast'); } catch (eF) {}
try {
var fm = {}; gapReadObjects_(ss, 'marketplaces').forEach(function (m) { fm[gapStr_(m.company) + '||' + gapCanonCountry_(m.country) + '||' + gapStr_(m.marketplace)] = gapStr_(m.fulfillment_model).toLowerCase(); });
var rules;
if (typeof warehouseAllocationSnapshot_ === 'function') { var sn = warehouseAllocationSnapshot_(); rules = ((sn && sn.rows) || []).map(function (row) { var o = {}; (sn.headers || []).forEach(function (h, i) { o[h] = row[i]; }); return o; }); }
else rules = gapReadObjects_(ss, 'replenishment_demand_allocation_rules');
(rules || []).forEach(function (r) { var w = gapStr_(r.destination_warehouse_id); if (!w) return; var k = gapStr_(r.company) + '||' + gapCanonCountry_(r.country) + '||' + gapStr_(r.marketplace), f = fm[k];
  if (f === 'platform_fulfilled') return;
  if (f === 'hybrid') { (out.hybridByWh[w] = out.hybridByWh[w] || []); if (out.hybridByWh[w].indexOf(k) === -1) out.hybridByWh[w].push(k); return; }   // b6: per SKU below
  var t = gapNoteSite_(k) + '=' + (f || 'unknown'); (out.byWh[w] = out.byWh[w] || []); if (out.byWh[w].indexOf(t) === -1) out.byWh[w].push(t);
  (out.byWhKeys[w] = out.byWhKeys[w] || []); if (!out.byWhKeys[w].some(function (x) { return x.key === k; })) out.byWhKeys[w].push({ key: k, label: t }); });
} catch (e) { out.unreadable = true; }
// b6: marketplace_skus modes, read only when a hybrid site links a 3PL; a read failure leaves every hybrid SKU UNRESOLVED (held), nothing else.
if (!out.unreadable && Object.keys(out.hybridByWh).length) {
  try { gapReadObjects_(ss, 'marketplace_skus').forEach(function (r) { var sk = gapStr_(r.sku); if (!sk || gapStr_(r.inventory_condition).toUpperCase() === 'LIKE_NEW' || gapStr_(r.marketplace_sku_status).toLowerCase() === 'inactive') return; var mk = gapStr_(r.company) + '||' + gapCanonCountry_(r.country) + '||' + gapStr_(r.marketplace) + '||' + sk, v = gapStr_(r.fulfillment_model).toLowerCase();
    (out.mskModes[mk] = out.mskModes[mk] || []); if (out.mskModes[mk].indexOf(v) === -1) out.mskModes[mk].push(v); }); } catch (eM) { out.mskUnreadable = true; }
}
return out;
}
// b6: the self links of ONE 3PL x SKU. sites = site-wide links (unchanged) + hybrid sites whose SKU mode is not explicitly platform_fulfilled.
// reason: SHARED_WITH_SELF_FULFILLED when any link is a self link (a non-platform site, or a hybrid site whose SKU is self_fulfilled);
// HYBRID_SKU_MODE_UNRESOLVED when the only links are hybrid sites whose SKU mode is blank / unknown / missing / conflicting / unreadable; else null.
function gapOpSelfLinkFor_(sl, wh, sku) {
function participates(key) {
if (!Array.isArray(sl.listingRows)) return true;
var parts = key.split('||'), rows = sl.listingRows.filter(function (r) { return gapStr_(r.company) === parts[0] && gapCanonCountry_(r.country) === parts[1] && gapStr_(r.marketplace) === parts[2] && gapStr_(r.sku) === gapStr_(sku); });
if (!rows.length) return true; // missing identity is unknown, never proof the pool is free
if (rows.every(function (r) { return gapStr_(r.inventory_condition).toUpperCase() === 'LIKE_NEW' || gapStr_(r.marketplace_sku_status).toLowerCase() === 'inactive'; })) return false;
if (Array.isArray(sl.forecastRows) && typeof recoWsMissingForecastScope_ === 'function' && recoWsMissingForecastScope_(sl.forecastRows, { company: parts[0], country: parts[1], marketplace: parts[2] }, sl.calculationMonth)) return false;
return true;
}
var sites = sl.byWhKeys && sl.byWhKeys[wh] ? sl.byWhKeys[wh].filter(function (x) { return participates(x.key); }).map(function (x) { return x.label; }) : (sl.byWh[wh] || []).slice(), self = sites.length > 0, unresolved = false;
(sl.hybridByWh[wh] || []).forEach(function (k) {
  if (!participates(k)) return;
  var modes = sl.mskUnreadable ? null : (sl.mskModes[k + '||' + gapStr_(sku)] || []), m = modes === null ? 'unreadable' : !modes.length ? 'missing' : modes.length > 1 ? 'conflict' : (modes[0] || 'blank');
  if (m === 'platform_fulfilled') return;
  if (m === 'self_fulfilled') self = true; else unresolved = true;
  sites.push(gapNoteSite_(k) + '=hybrid:' + gapNoteTok_(sku) + '=' + m);
});
return { sites: sites, reason: self ? 'SHARED_WITH_SELF_FULFILLED' : unresolved ? 'HYBRID_SKU_MODE_UNRESOLVED' : null };
}
function gapOpReadSupplyPoolFacts_(ss, calculationMonth) {
var whById = {}, factoryWhIds = {};
gapReadObjects_(ss, 'warehouses').forEach(function (w) {
var id = gapStr_(w.warehouse_id); if (!id) return;
whById[id] = { company: gapStr_(w.company), country: gapCanonCountry_(w.country), type: gapStr_(w.warehouse_type).toUpperCase(), active: gapTruthy_(w.is_active), factory: gapTruthy_(w.is_factory_warehouse),
newEligible: (gapStr_(w.warehouse_purpose).toUpperCase() || 'GENERAL') === 'GENERAL' && (!gapStr_(w.is_replenishment_enabled) || gapTruthy_(w.is_replenishment_enabled)) };
if (whById[id].factory) factoryWhIds[id] = 1;
});
var priorityByMkt = {};
gapReadObjects_(ss, 'marketplaces').forEach(function (m) {
var key = gapStr_(m.company) + '||' + gapCanonCountry_(m.country) + '||' + gapStr_(m.marketplace);
var ap = gapNum_(m.allocation_priority); if (ap !== null) priorityByMkt[key] = ap;
});

// b4 (Owner three-layer rule, layer 2; 2026-11-21): the overseas 3PL pool is a SEPARATE transfer source for platform receivers. It never
// enters the platform opening (42_ RECO_WS_OVERSEAS_TO_PLATFORM_OPENING_) - it only reduces the remaining FACTORY net need. Offered =
// one readable row per warehouse x SKU (b5: no date / row-order resolution of duplicates) of an active 3PL with a known company (wh_available_stock is already net of the
// system's reservations - 63_ GROSS semantic - and excludes wh_on_the_way_qty). Everything else is HELD and LISTED with its reason, never
// summed, guessed or dropped silently: WAREHOUSE_COMPANY_UNKNOWN, WAREHOUSE_TYPE_UNKNOWN, MULTIPLE_STOCK_ROWS (several rows on the latest
// date, or several rows without a readable date), POOL_STOCK_UNREADABLE, and - INTERIM rule, switch GAP_OP_POOL_INTERIM_SHARED_HOLD_ -
// SHARED_WITH_SELF_FULFILLED / HYBRID_SKU_MODE_UNRESOLVED (b6) / ALLOCATION_RULES_UNREADABLE: a 3PL that any allocation rule links to a site that is not platform_fulfilled
// (b6: for a hybrid site, only when THIS SKU's mode is not explicitly platform_fulfilled)
// is that site's fulfilment stock (42_ WAREHOUSE path counts it), so it is not offered a second time. (ABC cut: B7r3 bucket c replaces it.)
var overseasPoolsByKey = {}, heldOverseasPools = [], ovGroups_ = {}, selfLinked_ = GAP_OP_POOL_INTERIM_SHARED_HOLD_ ? gapOpSelfLinkedWarehouses_(ss, calculationMonth) : { byWh: {}, unreadable: false, hybridByWh: {}, mskModes: {}, mskUnreadable: false };
gapReadObjects_(ss, 'overseas_inventory_snapshot').forEach(function (r) {
var wh = gapStr_(r.warehouse_id), sku = gapStr_(r.sku); if (!wh || !sku) return;
var meta = whById[wh]; if (!meta) return;
if (meta.type && meta.type !== '3PL') return;   // FBA / factory / other typed warehouses are not overseas transfer pools (unchanged)
if (!meta.active) return;                       // an inactive warehouse is not a pool (unchanged)
var gk = wh + '||' + sku;
(ovGroups_[gk] = ovGroups_[gk] || { key: gapStr_(meta.company) + '||' + meta.country + '||' + sku, warehouseId: wh, sku: sku, meta: meta, rows: [] }).rows.push({ q: gapNum_(r.wh_available_stock), day: gapOvDay_(r.snapshot_date) });
});
Object.keys(ovGroups_).sort().forEach(function (gk) {
var g = ovGroups_[gk], pick = null, why = null, superseded = 0, link_ = gapOpSelfLinkFor_(selfLinked_, g.warehouseId, g.sku);   // b6: SKU-level for hybrid sites
if (g.rows.length === 1) pick = g.rows[0];   // b5 (b): the grain is ONE current row per warehouse_id + sku (05_ / 31_ / 81_); several rows are a data conflict, never resolved by snapshot_date or row order
if (!gapStr_(g.meta.company)) why = 'WAREHOUSE_COMPANY_UNKNOWN';
else if (!g.meta.type) why = 'WAREHOUSE_TYPE_UNKNOWN';
else if (!pick) why = 'MULTIPLE_STOCK_ROWS';
else if (pick.q === null || pick.q < 0) why = 'POOL_STOCK_UNREADABLE';
else if (!g.meta.newEligible) why = 'WAREHOUSE_CONDITION_INELIGIBLE';
else if (GAP_OP_POOL_INTERIM_SHARED_HOLD_ && selfLinked_.unreadable) why = 'ALLOCATION_RULES_UNREADABLE';
else if (GAP_OP_POOL_INTERIM_SHARED_HOLD_ && link_.reason) why = link_.reason;   // b6: SHARED_WITH_SELF_FULFILLED | HYBRID_SKU_MODE_UNRESOLVED
if (why) { heldOverseasPools.push({ key: g.key, warehouseId: g.warehouseId, sku: g.sku, physicalQty: (pick && pick.q !== null && pick.q >= 0) ? pick.q : null, rows: g.rows.length, snapshotDate: pick ? (pick.day || null) : null, sites: link_.sites.slice(0, 10), reason: why }); return; }
(overseasPoolsByKey[g.key] = overseasPoolsByKey[g.key] || []).push({ poolKey: 'OV:' + g.warehouseId + ':' + g.sku, poolType: 'THREE_PL', warehouseId: g.warehouseId, effectiveSupplyQty: pick.q });   // the AD1 pool shape (KMMSA / 61_ / 74_ unchanged); older superseded rows: not offered
});

// D5-V3 (Owner OD-3 + D1, 2026-11-13): a factory pool is AVAILABLE = current - reserved. The reserved units belong to a
// created Shipment (draft / ready_to_ship) and are counted ONCE through it (KMDR planned incoming at its ETA), never also
// as free pool. A blank reserved cell = 0 (as 21_ reads it). A reserved value that is not a number, is negative, or exceeds
// current is UNKNOWN ownership: the pool is not offered (never guessed) and the row is named in poolIssues. Inventory is
// never modified here.
var factoryPoolsBySku = {}, poolIssues = [];
var fcRows_ = gapReadObjects_(ss, 'factory_stock'), fcCount_ = {};   // b5 (b): factory_stock grain = one row per warehouse_id + sku (81_ DB_DUPLICATE_KEY)
fcRows_.forEach(function (r) { var k = gapStr_(r.warehouse_id) + '||' + gapStr_(r.sku); fcCount_[k] = (fcCount_[k] || 0) + 1; });
var fcDupSeen_ = {};
fcRows_.forEach(function (r) {
if (fcCount_[gapStr_(r.warehouse_id) + '||' + gapStr_(r.sku)] > 1 && factoryWhIds[gapStr_(r.warehouse_id)]) { var dk_ = gapStr_(r.warehouse_id) + '||' + gapStr_(r.sku); if (!fcDupSeen_[dk_]) { fcDupSeen_[dk_] = 1; poolIssues.push({ code: 'FACTORY_STOCK_DUPLICATE_ROWS', warehouseId: gapStr_(r.warehouse_id), sku: gapStr_(r.sku), rows: fcCount_[dk_] }); } return; }
var q = gapNum_(r.fac_current_stock); if (q === null || q < 0) return;
var wh = gapStr_(r.warehouse_id), sku = gapStr_(r.sku); if (!wh || !sku) return;
if (!factoryWhIds[wh]) return;
var resRaw = r.fac_reserved_stock, res = (resRaw === '' || resRaw === null || resRaw === undefined) ? 0 : gapNum_(resRaw);
if (res === null || res < 0 || res > q) { poolIssues.push({ code: 'FACTORY_RESERVED_STOCK_INVALID', warehouseId: wh, sku: sku, current: q, reserved: (res === null ? gapStr_(resRaw) : res) }); return; }
(factoryPoolsBySku[sku] = factoryPoolsBySku[sku] || []).push({ poolKey: 'FC:' + wh + ':' + sku, poolType: 'FACTORY', warehouseId: wh, effectiveSupplyQty: q - res, currentQty: q, reservedQty: res, sourceCountry: whById[wh].country });   // R11 §4.1: warehouses.country = the source-policy key (never the id text)
});
return { overseasPoolsByKey: overseasPoolsByKey, heldOverseasPools: heldOverseasPools, factoryPoolsBySku: factoryPoolsBySku,
eligibleFactoryWarehouseIds: Object.keys(factoryWhIds).sort(), priorityByMkt: priorityByMkt, poolIssues: poolIssues };
}





















function gapBlockedIssue_(scope, res, fallbackCode, list, keyOf) {
var first = (res && res.issues && res.issues[0]) || null;
return {
scope: scope,
code: (first && first.code) || fallbackCode,
message: (first && first.message) || null,
receiverKeys: (list || []).map(keyOf)
};
}

function gapOpBuildSupplyAllocation_(receivers, poolFacts, contention) {
var out = {}, issues = [];
if (typeof KMMSA === 'undefined' || !KMMSA || typeof KMMSA.allocateMarketplaceReceiverSupply !== 'function') {
return { byReceiverKey: out, issues: [{ scope: '', code: 'KMMSA_NOT_BUNDLED' }] };
}
var contendedSkus = (contention && contention.contendedSkus) || {};
var partition = (contention && contention.partition) || {};
var partitionBySource = (contention && contention.partitionBySource) || {};
var blockedSkus = (contention && contention.blockedSkus) || {};
var reallocation = (contention && contention.reallocation) || {};                       // R11: per receiver {i,p,n,o,r} of the final pass
var xcoV = (contention && contention.xco && contention.xco.v) || null, xcoBlockedKeys = (contention && contention.xco && contention.xco.blockedKeys) || {};
var byCompanySku = {};
(receivers || []).forEach(function (r) {
(byCompanySku[r.company + '||' + r.sku] = byCompanySku[r.company + '||' + r.sku] || []).push(r);
});
function ensure(k) { if (!out[k]) out[k] = { overseasCoveredQty: 0, factoryCoveredQty: 0, factoryBySource: {} }; return out[k]; }
function addFactorySource(rec, wh, q) { wh = gapStr_(wh); if (wh && q > 0) rec.factoryBySource[wh] = (rec.factoryBySource[wh] || 0) + q; }
function recvKeyOf(r) { return r.key || gapReceiverKey_(r.company, r.country, r.marketplace, r.sku); }
function msaReceivers(list, eligiblePoolTypes) {
return list.map(function (r) {
var o = { company: r.company, country: r.country, marketplace: r.marketplace, sku: r.sku, demandQty: r.demandQty, allocationPriority: r.allocationPriority, requiredByDate: r.requiredByDate };
if (eligiblePoolTypes) o.eligiblePoolTypes = eligiblePoolTypes;
return o;
});
}
Object.keys(byCompanySku).forEach(function (cs) {
var list = byCompanySku[cs], sku = list[0].sku, pools = poolFacts.factoryPoolsBySku[sku] || [];
if (!pools.length) return;
if (contendedSkus[sku] && blockedSkus[sku]) {   // R11: the cross-company pass refused this SKU (fail closed, named) - never READY on a partial result
var bk = blockedSkus[sku];
issues.push({ scope: cs, code: gapStr_(bk.code) || 'FACTORY_XCO_FINAL_BLOCKED', note: gapStr_(bk.note) || gapStr_(bk.code) || 'FACTORY_XCO_FINAL_BLOCKED', message: bk.message || null, receiverKeys: list.map(recvKeyOf) });
return;
}
if (contendedSkus[sku]) {
list.forEach(function (r) {
var rk = recvKeyOf(r);
if (!Object.prototype.hasOwnProperty.call(partition, rk)) throw new RangeError('FACTORY_CONTENTION_PARTITION_MISSING: ' + rk);
var rec = ensure(rk); rec.factoryCoveredQty += (partition[rk] || 0);
var bs = partitionBySource[rk] || {};
for (var wh in bs) if (Object.prototype.hasOwnProperty.call(bs, wh)) addFactorySource(rec, wh, bs[wh]);
var x = reallocation[rk];   // R11 §4.4: the cross-company FINAL pass for this receiver (the one authority for a contended SKU)
if (x) { rec.factoryAvailableQtySnapshot = x.i; rec.factoryProtectedQty = x.p; rec.reallocationInQty = x.n; rec.reallocationOutQty = x.o;
rec.factoryRemainingNewProductionByTier = Array.isArray(x.r) ? x.r.slice() : null; rec.factoryXcoVersion = xcoV; }
});
var frozenByCode = {};   // R11: identities the final pass froze (unknown need / overseas) are BLOCKED, named - unknown != 0
list.forEach(function (r) { var c_ = xcoBlockedKeys[recvKeyOf(r)]; if (c_) (frozenByCode[c_] = frozenByCode[c_] || []).push(r); });
Object.keys(frozenByCode).sort().forEach(function (c_) { issues.push({ scope: cs, code: c_, note: c_, message: 'factory final pass could not settle this identity', receiverKeys: frozenByCode[c_].map(recvKeyOf) }); });
return;
}
var elig = gapOpFactoryEligibility_(pools, list[0].company);   // R11 §4.1: company-local first allocation honours the source policy too
if (elig.unresolved.length) { issues.push(gapOpPolicyUnresolvedIssue_(cs, elig.unresolved, list, recvKeyOf)); return; }
var eligSet = {}; elig.ids.forEach(function (w) { eligSet[w] = 1; });
pools = pools.filter(function (p) { return eligSet[gapStr_(p.warehouseId)]; });
if (!pools.length) return;   // a KNOWN zero: no factory this company may be allocated (e.g. KM vs a TW-only factory)
var res = KMMSA.allocateMarketplaceReceiverSupply({ company: list[0].company, masterSku: sku, factoryPools: pools, eligibleFactoryWarehouseIds: elig.ids, receivers: msaReceivers(list) });
if (!res || res.blocked) { issues.push(gapBlockedIssue_(cs, res, 'FACTORY_ALLOCATION_BLOCKED', list, recvKeyOf)); return; }
for (var k in res.byReceiver) if (Object.prototype.hasOwnProperty.call(res.byReceiver, k)) ensure(k).factoryCoveredQty += (res.byReceiver[k].allocatedFactoryQty || 0);

if (res.factory && Array.isArray(res.factory.allocations)) {
res.factory.allocations.forEach(function (a) { if (out[a.demandKey]) addFactorySource(out[a.demandKey], a.sourceWarehouseId, (a.allocatedQty || 0)); });
} else if (res.singleReceiver) {
var eids = eligSet;
var soleKey = recvKeyOf(list[0]), soleRec = out[soleKey];
if (soleRec) pools.forEach(function (p) { if (eids[gapStr_(p.warehouseId)]) addFactorySource(soleRec, p.warehouseId, (gapNum_(p.effectiveSupplyQty) || 0)); });
}
});
var ov = gapOpOverseasCover_(receivers, poolFacts);   // R11 §4.3: the same overseas computation the final pass used
issues = issues.concat(ov.issues);
for (var k2 in ov.byKey) if (Object.prototype.hasOwnProperty.call(ov.byKey, k2)) ensure(k2).overseasCoveredQty += ov.byKey[k2];
return { byReceiverKey: out, issues: issues };
}











function gapOpApplyFactorySurplusReallocation_(allocMap, receivers, poolFacts, calculationDate, contendedSkus) {   // R11: contendedSkus = settled by the cross-company final pass (one authority per SKU)
if (typeof KMFSR === 'undefined' || !KMFSR || typeof KMFSR.reallocatePreallocatedFactorySupply !== 'function') return { applied: false, reason: 'KMFSR_NOT_BUNDLED', groups: 0, transfers: 0 };
if (typeof KMCALC === 'undefined' || !KMCALC || typeof KMCALC.classifyRequiredByWindow !== 'function') return { applied: false, reason: 'KMCALC_NOT_BUNDLED', groups: 0, transfers: 0 };
if (!gapStr_(calculationDate)) return { applied: false, reason: 'CALCULATION_DATE_UNRESOLVED', groups: 0, transfers: 0 };
var eids = (poolFacts.eligibleFactoryWarehouseIds || []).slice();
var byGroup = {};
(receivers || []).forEach(function (r) {
if (!allocMap[r.key]) return;
if (contendedSkus && contendedSkus[gapStr_(r.sku)]) return;
var actionable = false;
try { actionable = !!KMCALC.classifyRequiredByWindow({ calculationDate: calculationDate, requiredByDate: r.requiredByDate }).engineB.allocationEligible; }
catch (e) { actionable = false; }
if (!actionable) return;
var g = r.company + '||' + r.sku;
(byGroup[g] = byGroup[g] || { masterSku: r.sku, receivers: [] }).receivers.push(r);
});
var groups = 0, transfers = 0;
Object.keys(byGroup).forEach(function (g) {
var grp = byGroup[g];
var coEids = gapOpFactoryEligibility_(poolFacts.factoryPoolsBySku[grp.masterSku] || [], grp.receivers[0].company).ids;   // R11 §4.1: same-company moves stay inside the company's legal sources
var kmfsrReceivers = grp.receivers.map(function (r) {
var a = allocMap[r.key] || {};
return { demandKey: r.key, requiredByDate: r.requiredByDate, allocationPriority: r.allocationPriority,
projectedRequirementQty: Math.max(0, (r.gapQty != null ? r.gapQty : r.demandQty) || 0),
eligibleFactoryWarehouseIds: coEids.slice(), initialAllocationBySource: a.factoryBySource || {} };
});
var totalFactory = 0; kmfsrReceivers.forEach(function (x) { for (var w in x.initialAllocationBySource) if (Object.prototype.hasOwnProperty.call(x.initialAllocationBySource, w)) totalFactory += x.initialAllocationBySource[w]; });
if (totalFactory <= 0) return;
var out;
try { out = KMFSR.reallocatePreallocatedFactorySupply({ masterSku: grp.masterSku, calculationDate: calculationDate, unusedFactorySupplyQty: 0, receivers: kmfsrReceivers }); }
catch (e2) { return; }
groups++;
(out.receivers || []).forEach(function (f) {
var a = allocMap[f.demandKey]; if (!a) return;
var initial = f.initialFactoryAllocationQty || 0, inQ = f.reallocatedInQty || 0, outQ = f.reallocatedOutQty || 0;
a.factoryAvailableQtySnapshot = initial;
a.reallocationInQty = inQ; a.reallocationOutQty = outQ;
a.factoryCoveredQty = Math.max(0, initial - outQ + inQ);
});
// R11 §4.4 (R10 X7): a same-company transfer moves units of ONE source warehouse - the per-warehouse ledger moves with them,
// so S factoryBySource stays == factoryCoveredQty for donor and receiver.
(out.transferLedger || []).forEach(function (t) {
var wh = gapStr_(t.sourceWarehouseId), q = Number(t.qty) || 0, dA = allocMap[t.donorDemandKey], rA = allocMap[t.receiverDemandKey];
if (!wh || q <= 0 || !dA || !rA) return;
dA.factoryBySource = dA.factoryBySource || {}; rA.factoryBySource = rA.factoryBySource || {};
dA.factoryBySource[wh] = (dA.factoryBySource[wh] || 0) - q; if (dA.factoryBySource[wh] <= 0) delete dA.factoryBySource[wh];
rA.factoryBySource[wh] = (rA.factoryBySource[wh] || 0) + q;
});
transfers += (out.transferLedger || []).length;
});
return { applied: true, groups: groups, transfers: transfers };
}


















function gapOpFindFactoryContentionCandidates_(ss, poolFacts) {
var rows = gapReadObjects_(ss, 'marketplace_skus');
var companiesBySku = {}, scopeRowsBySku = {};
rows.forEach(function (r) {
var company = gapStr_(r.company), country = gapStr_(r.country), marketplace = gapStr_(r.marketplace), sku = gapStr_(r.sku);
if (!company || !country || !marketplace || !sku) return;
(companiesBySku[sku] = companiesBySku[sku] || {})[company] = 1;
(scopeRowsBySku[sku] = scopeRowsBySku[sku] || []).push({ company: company, country: country, marketplace: marketplace });
});
var candidateSkus = {}, scopeSeen = {}, candidateScopes = [];
Object.keys(companiesBySku).forEach(function (sku) {
if (Object.keys(companiesBySku[sku]).length < 2) return;
if (!(poolFacts.factoryPoolsBySku[sku] || []).length) return;
candidateSkus[sku] = 1;
scopeRowsBySku[sku].forEach(function (s) {
var k = s.company + '||' + s.country + '||' + s.marketplace;
if (scopeSeen[k]) return; scopeSeen[k] = 1; candidateScopes.push(s);
});
});
return { candidateSkus: candidateSkus, candidateScopes: candidateScopes,
candidateSkuCount: Object.keys(candidateSkus).length, candidateScopeCount: candidateScopes.length };
}







function gapOpComputeFactoryContention_(receivers, poolFacts, opts) {
var contendedSkus = {}, partition = {}, partitionBySource = {}, issues = [];
var reallocation = {}, xco = gapOpXcoNewState_(), xcoLedgerBySku = {};
var calcDate_ = gapStr_(opts && opts.calculationDate);
if (typeof KMAR === 'undefined' || !KMAR || typeof KMAR.allocateFactoryCrossCompany !== 'function') {
return { contendedSkus: contendedSkus, partition: partition, issues: [{ code: 'KMAR_NOT_BUNDLED' }], contendedSkuCount: 0, contendedReceiverCount: 0 };
}
var bySku = {};
(receivers || []).forEach(function (r) {
var sku = gapStr_(r.sku); if (!sku) return;
if (!(poolFacts.factoryPoolsBySku[sku] || []).length) return;
var rk = r.key || gapReceiverKey_(r.company, r.country, r.marketplace, r.sku);
var g = bySku[sku] || (bySku[sku] = { companies: {}, byCompany: {}, all: [] });
g.companies[r.company] = 1;
(g.byCompany[r.company] = g.byCompany[r.company] || []).push({ r: r, key: rk });
g.all.push(r);
});
var blockedSkus = {};
Object.keys(bySku).forEach(function (sku) {
var g = bySku[sku], companies = Object.keys(g.companies).sort();
if (companies.length < 2) return;
var pools = poolFacts.factoryPoolsBySku[sku] || [];
var unresolved_ = gapOpFactoryEligibility_(pools, '').unresolved;   // R11 §4.1: a factory country with no approved policy -> eligibility UNKNOWN for every company
if (unresolved_.length) {
contendedSkus[sku] = 1;
companies.forEach(function (co) { g.byCompany[co].forEach(function (x) { partition[x.key] = 0; partitionBySource[x.key] = {}; }); });
blockedSkus[sku] = { code: 'FACTORY_SOURCE_POLICY_UNRESOLVED', note: 'FACTORY_SOURCE_POLICY_UNRESOLVED: ' + unresolved_.join(',') };
issues.push({ sku: sku, code: 'FACTORY_SOURCE_POLICY_UNRESOLVED', warehouses: unresolved_ });
return;
}
var perCompany = companies.map(function (co) {
var coEids = gapOpFactoryEligibility_(pools, co).ids;   // R11 §4.1: CN shared / TW ResUS-only, by warehouses.country
var demands = g.byCompany[co].map(function (x) {
var r = x.r;
return { demandKey: x.key, company: co, marketplace: gapStr_(r.marketplace) || x.key, destinationWarehouseId: x.key,
requiredByDate: gapStr_(r.requiredByDate), allocationPriority: (r.allocationPriority != null ? r.allocationPriority : 0),
demandQty: r.demandQty, eligibleFactoryWarehouseIds: coEids.slice() };
});
return { company: co, factoryPools: pools, demands: demands };
});
var res;
try { res = KMAR.allocateFactoryCrossCompany(sku, perCompany); }
catch (e) {   // R12: a shared SKU whose cross-company allocation failed is BLOCKED for EVERY company - never a per-company fallback on the shared pool
var em_ = e && e.message ? String(e.message) : String(e);
contendedSkus[sku] = 1;
companies.forEach(function (co) { g.byCompany[co].forEach(function (x) { partition[x.key] = 0; partitionBySource[x.key] = {}; }); });
blockedSkus[sku] = { code: 'FACTORY_CROSS_COMPANY_ALLOCATION_ERROR', note: 'FACTORY_CROSS_COMPANY_ALLOCATION_ERROR: cross-company factory allocation failed (re-run the Order Planning job)', message: em_ };
issues.push({ sku: sku, code: 'FACTORY_CROSS_COMPANY_ALLOCATION_ERROR', message: em_ }); return; }
contendedSkus[sku] = 1;
companies.forEach(function (co) { g.byCompany[co].forEach(function (x) { if (!Object.prototype.hasOwnProperty.call(partition, x.key)) { partition[x.key] = 0; partitionBySource[x.key] = {}; } }); });
(res && res.allocations ? res.allocations : []).forEach(function (a) {
if (!Object.prototype.hasOwnProperty.call(partition, a.demandKey)) return;
partition[a.demandKey] += (a.allocatedQty || 0);
var wh = gapStr_(a.sourceWarehouseId);
if (wh && (a.allocatedQty || 0) > 0) partitionBySource[a.demandKey][wh] = (partitionBySource[a.demandKey][wh] || 0) + (a.allocatedQty || 0);
});
// ---- R11 §4: the cross-company FINAL pass over the complete holder set of this SKU ----
xco.fp[sku] = gapOpXcoFingerprint_(pools);
if (typeof KMXCO === 'undefined' || !KMXCO || typeof KMXCO.releaseCrossCompanyFactorySurplus !== 'function' || typeof KMMSA === 'undefined' || !KMMSA) {
blockedSkus[sku] = { code: 'FACTORY_XCO_FINAL_BLOCKED', note: 'FACTORY_XCO_FINAL_BLOCKED: KMXCO_NOT_BUNDLED' }; issues.push({ sku: sku, code: 'KMXCO_NOT_BUNDLED' }); return;
}
var ovc = gapOpOverseasCover_(g.all, poolFacts), out_;
try {
out_ = KMXCO.releaseCrossCompanyFactorySurplus({ masterSku: sku, sourcePolicy: KMFSA,
tierStartDates: { T1: gapStr_(g.all[0].requiredByDate) },
pools: pools.map(function (p) { var o = { warehouseId: p.warehouseId, sourceCountry: p.sourceCountry, availableQty: gapNum_(p.effectiveSupplyQty) }; if (calcDate_) o.availableDate = calcDate_; return o; }),
receivers: g.all.map(function (r) { var rk = r.key || gapReceiverKey_(r.company, r.country, r.marketplace, r.sku);
return { demandKey: rk, company: r.company, allocationPriority: (r.allocationPriority != null ? r.allocationPriority : 0), tierNeed: r.tierNeed || null,
overseasCoveredQty: ovc.unknownKeys[rk] ? null : (ovc.byKey[rk] || 0), initialBySource: partitionBySource[rk] || {} }; }) });
} catch (eX) {
blockedSkus[sku] = { code: 'FACTORY_XCO_FINAL_BLOCKED', note: 'FACTORY_XCO_FINAL_BLOCKED: ' + gapNoteTok_((eX && eX.code) || 'ERROR'), message: eX && eX.message ? String(eX.message) : String(eX) };
issues.push({ sku: sku, code: 'FACTORY_XCO_FINAL_BLOCKED', message: blockedSkus[sku].message }); return;
}
out_.receivers.forEach(function (f) {
partition[f.demandKey] = f.finalQty; partitionBySource[f.demandKey] = f.finalBySource;
reallocation[f.demandKey] = { i: f.initialQty, p: f.protectedQty, n: f.inQty, o: f.outQty, r: f.remainingByTier ? [f.remainingByTier.T1, f.remainingByTier.T2, f.remainingByTier.T3, f.remainingByTier.T4] : null };
if (f.frozen) xco.blockedKeys[f.demandKey] = f.frozen;
});
xco.dg[sku] = {};   // R12 P1-B: the decision inputs this split was computed on, per company (verified by every slice)
companies.forEach(function (co) { xco.dg[sku][co] = gapOpXcoInputDigest_(g.byCompany[co].map(function (e) { return e.r; }), ovc, gapOpFactoryEligibility_(pools, co).ids, calcDate_); });
(out_.issues || []).forEach(function (i) { issues.push({ sku: sku, code: i.code, demandKey: i.demandKey || null, warehouseId: i.warehouseId || null }); });
xcoLedgerBySku[sku] = { sourceLedger: out_.sourceLedger, transfers: out_.transfers, totals: out_.totals };
});
var rc = 0; for (var k in partition) if (Object.prototype.hasOwnProperty.call(partition, k)) rc++;
return { contendedSkus: contendedSkus, partition: partition, partitionBySource: partitionBySource, blockedSkus: blockedSkus, reallocation: reallocation, xco: xco, xcoLedgerBySku: xcoLedgerBySku,
issues: issues, contendedSkuCount: Object.keys(contendedSkus).length, contendedReceiverCount: rc };
}




function gapOpRunFactoryContentionPrepass_(io, ss, poolFacts) {
var discovery = gapOpFindFactoryContentionCandidates_(ss, poolFacts);
if (!discovery.candidateScopeCount) {
return { contention: { contendedSkus: {}, partition: {}, partitionBySource: {}, blockedSkus: {}, reallocation: {}, xco: gapOpXcoNewState_() }, candidateSkuCount: discovery.candidateSkuCount,
candidateScopeCount: 0, harvestedReceiverCount: 0, contendedSkuCount: 0, contendedReceiverCount: 0, issues: [] };
}
var harvested = gapOpHarvestReceivers_(discovery.candidateScopes, io, ss, poolFacts, { skuFilter: discovery.candidateSkus });
gapOpRequireCompleteHarvest_(harvested);
var contention = gapOpComputeFactoryContention_(harvested.receivers, poolFacts, { calculationDate: harvested.calculationDate });
// R12 P1-B: candidate SKUs the pre-pass did NOT settle cross-company, with the (< 2) companies it saw receivers for. A slice
// that finds another company's receivers (or a SKU shared now that is in neither list) refuses it - FACTORY_XCO_INPUT_DRIFT.
// A candidate with >= 2 companies that is not contended (cross-company allocation error) is left out: the slices block it.
if (contention.xco) { contention.xco.nc = {}; Object.keys(discovery.candidateSkus || {}).forEach(function (sk) {
if (contention.contendedSkus && contention.contendedSkus[sk]) return;
var cos = {}; harvested.receivers.forEach(function (r) { if (r.sku === sk) cos[r.company] = 1; });
if (Object.keys(cos).length < 2) contention.xco.nc[sk] = Object.keys(cos).sort(); }); }
// R11 §4.6: the persisted object carries the SOURCE GRAIN and the final-pass state (46_ stores it opaquely, chunked).
var persisted = { contendedSkus: contention.contendedSkus, partition: contention.partition, partitionBySource: contention.partitionBySource,
blockedSkus: contention.blockedSkus, reallocation: contention.reallocation, xco: contention.xco };
var bytes = gapOpUtf8Len_(JSON.stringify(persisted));
if (bytes > GAP_OP_XCO_CONTENTION_MAX_BYTES_) throw new Error('CONTENDED_FACTORY_PARTITION_SIZE_LIMIT: ' + bytes + ' bytes > ' + GAP_OP_XCO_CONTENTION_MAX_BYTES_ + ' (cross-company final-pass state; the job fails closed instead of dropping the source grain)');
return { contention: persisted, xcoLedgerBySku: contention.xcoLedgerBySku, contentionBytes: bytes,
candidateSkuCount: discovery.candidateSkuCount, candidateScopeCount: discovery.candidateScopeCount,
harvestedReceiverCount: harvested.receivers.length, contendedSkuCount: contention.contendedSkuCount,
contendedReceiverCount: contention.contendedReceiverCount, issues: contention.issues };
}






function handleRecalculateInventoryReplenishmentGapBatch_(body, io) {
if (!io) {
var ctx = gapCalcResolveContext_('INVENTORY');
if (!ctx.ok) return gapBatchEnvelope_(false, null, ctx.code, ctx.message);
io = gapMaterializationDefaultIo_(ctx);
}
return gapRunBatch_(body, io, { product: 'INVENTORY', table: INV_GAP_TABLE_, headers: INV_GAP_HEADERS_, map: gapInvMapFromLines_ });
}













function gapOpHarvestReceivers_(scopes, io, ss, poolFacts, opts) {
opts = opts || {};
var skuFilter = opts.skuFilter || null;
var receivers = [], envByScope = {}, s, scope, env, lines, calcMonth = '', calcDate = '';
for (s = 0; s < scopes.length; s++) {
scope = scopes[s];
var reqBody = { requestId: 'GAP-OP-H-' + (scope.company + '/' + scope.country + '/' + scope.marketplace), payload: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace }, pagination: { page: 1, size: GAP_MAX_SKUS_ } } };
try { env = gapWorkspaceGetAll_(io, reqBody, ss, skuFilter ? {skuAllowlist:Object.keys(skuFilter)} : null); } catch (e) { env = gapScopeException_(e); }
envByScope[scope.company + '||' + scope.country + '||' + scope.marketplace] = env;
if (!env || env.success !== true) continue;
if (!calcMonth && env.meta && env.meta.calculationMonth) calcMonth = gapStr_(env.meta.calculationMonth);
if (!calcDate && env.meta && env.meta.calculationDate) calcDate = gapStr_(env.meta.calculationDate);
lines = (env.data && env.data.lines) ? env.data.lines : [];
var country = gapCanonCountry_(scope.country), pkey = scope.company + '||' + country + '||' + scope.marketplace;
lines.forEach(function (L) {
if (!L || L.recommendationMode !== 'MARKETPLACE_ORDER_NEED' || L.blocked) return;
var sku = gapStr_(L.sku); if (!sku) return;
if (skuFilter && !skuFilter[sku]) return;
var demandQty = gapNum_(L.allocatedForecastQty); if (demandQty === null) return;
var mp = L.monthlyProjection; if (!mp || !mp.length || !gapStr_(mp[0].month)) return;
// R11 §4: the per-tier PLATFORM need (T1..T4 remainingGapQty of this first-pass projection) the final pass protects /
// fills; a missing tier or a non-numeric gap is UNKNOWN (null) - the final pass freezes that identity, never reads 0.
var tierNeed = {}; GAP_OP_TIERS_.forEach(function (t) { tierNeed[t] = null; });
mp.forEach(function (row) { if (row && Object.prototype.hasOwnProperty.call(tierNeed, row.tier)) { var g_ = (typeof row.remainingGapQty === 'number' && isFinite(row.remainingGapQty)) ? Math.max(0, row.remainingGapQty) : null; tierNeed[row.tier] = g_; } });
if (GAP_OP_TIERS_.some(function (t) { return tierNeed[t] === null; })) tierNeed = null;
receivers.push({ company: scope.company, country: country, marketplace: scope.marketplace, sku: sku,
demandQty: demandQty, requiredByDate: gapStr_(mp[0].month) + '-01',
gapQty: gapNum_(L.calculatedGap), tierNeed: tierNeed,





allocationPriority: (poolFacts.priorityByMkt[pkey] != null ? poolFacts.priorityByMkt[pkey] : null),
key: gapReceiverKey_(scope.company, country, scope.marketplace, sku) });
});
}
return { receivers: receivers, envByScope: envByScope, calculationMonth: calcMonth, calculationDate: calcDate };
}

function gapScopeException_(error) {
var raw = error && (error.safetyToken || error.schemaStatus || error.code || error.message);
var code = /^[A-Z][A-Z0-9_]+(?=:|\s|$)/.exec(String(raw || ''));
return { success: false, errors: [{ code: code ? code[0] : 'SCOPE_CALCULATION_EXCEPTION' }] };
}

// An incomplete receiver set cannot be used to divide shared factory stock.
function gapOpRequireCompleteHarvest_(harvested) {
var envs = harvested.envByScope || {}, errors = [];
Object.keys(envs).sort().forEach(function (key) {
if (!envs[key] || envs[key].success !== true) errors.push(gapScopeError_(key, envs[key]));
});
if (!errors.length) return;
var error = new Error('GAP_SCOPE_CALCULATION_FAILED: ' + errors.map(function (e) { return e.scope + '=' + e.code; }).join('; '));
error.scopeErrors = errors;
throw error;
}







// b4: the overseas stock of this platform line's company / canonical country / SKU that is NOT offered for transfer, with its reason.
function gapOpPoolHeldNote_(poolFacts, scope, sku, lines) {
if (!(lines || []).some(function (L) { return L && L.recommendationMode === 'MARKETPLACE_ORDER_NEED' && L.blocked !== true; })) return '';
var k = gapStr_(scope.company) + '||' + gapCanonCountry_(scope.country) + '||' + gapStr_(sku);
var ku = '||' + gapCanonCountry_(scope.country) + '||' + gapStr_(sku);   // a 3PL of UNKNOWN company: listed on every row of its country / SKU (owner never guessed)
var t = ((poolFacts && poolFacts.heldOverseasPools) || []).filter(function (h) { return h && (h.key === k || (h.reason === 'WAREHOUSE_COMPANY_UNKNOWN' && h.key === ku)); }).map(function (h) { return gapNoteTok_(h.warehouseId) + '=' + gapNoteTok_(h.reason) + (typeof h.physicalQty === 'number' ? ':' + gapNoteNum_(h.physicalQty) : ''); });
return t.length ? ' | OVERSEAS_POOL_HELD (not offered for transfer): ' + gapNoteList_(t) : '';
}
function gapProcessOrderPlanningScopeSlice_(scopes, io, ss, sheet, poolFacts, map, contention, runId) {   // D5-V3-R5G: runId optional
var pendingRows = [];
// R12 §4/§5: the merged calculation runs ONLY on a complete header manifest - before any read, allocation or write. Both owners
// (monolithic batch, 46_ job slices) pass through here; a refusal throws the named code (46_ retries then FAILED with it).
gapOpRequireMergedSchema_(sheet);
var acc = { scopesCalculated: 0, written: 0, ready: 0, blocked: 0, skipped: 0, errors: 0, scopeErrors: [], allocationIssues: [], receiversConsidered: 0, scopesReprojected: 0, calculatedAt: null, contendedSkuCount: 0, contendedReceiverCount: 0 };
var ts = gapBatchTimestamp_(io);
acc.calculatedAt = ts;


var harvested = gapOpHarvestReceivers_(scopes, io, ss, poolFacts);
gapOpRequireCompleteHarvest_(harvested);
var receivers = harvested.receivers, envByScope = harvested.envByScope, s, scope;



var effectiveContention = (contention != null) ? gapOpXcoGuardPersisted_(contention, ss, poolFacts, receivers, harvested.calculationDate, scopes) : gapOpComputeFactoryContention_(receivers, poolFacts, { calculationDate: harvested.calculationDate });   // R11 §4.5/§4.6
acc.contendedSkuCount = (effectiveContention && effectiveContention.contendedSkus) ? Object.keys(effectiveContention.contendedSkus).length : 0;
acc.contendedReceiverCount = (effectiveContention && effectiveContention.partition) ? Object.keys(effectiveContention.partition).length : 0;


var alloc = gapOpBuildSupplyAllocation_(receivers, poolFacts, effectiveContention);
acc.allocationIssues = alloc.issues; acc.receiversConsidered = receivers.length;
var allocMap = alloc.byReceiverKey, scopeHasAlloc = {};


var refusedBy = {}, refusedAll = {};   // B15-M1: refusedAll keeps EVERY refusal code of a receiver (refusedBy = the first, unchanged)
// R11: refusedBy carries a named note (code: warehouses) when the issue carries one; R16 integration keeps it with B15-M1's refusedAll.
(alloc.issues || []).forEach(function (i) { (i.receiverKeys || []).forEach(function (k) { if (!refusedBy[k]) refusedBy[k] = i.note || i.code;
var c = gapStr_(i.code); if (c) { (refusedAll[k] = refusedAll[k] || []); if (refusedAll[k].indexOf(c) === -1) refusedAll[k].push(c); } }); });


var f41CalcDate = (gapStr_(harvested.calculationMonth) ? harvested.calculationMonth + '-01' : '');
acc.factorySurplusReallocation = gapOpApplyFactorySurplusReallocation_(allocMap, receivers, poolFacts, f41CalcDate, (effectiveContention && effectiveContention.contendedSkus) || {});
// R11: a contended receiver carrying the final pass is always re-projected (a donor that released everything still
// writes its initial / in / out snapshots - never blank READY for a multi-company SKU).
receivers.forEach(function (r) { var a = allocMap[r.key]; if (a && (a.overseasCoveredQty > 0 || a.factoryCoveredQty > 0 || a.factoryXcoVersion)) scopeHasAlloc[r.company + '||' + r.country + '||' + r.marketplace] = 1; });
var xb_ = (effectiveContention && effectiveContention.blockedSkus) || {}, xl_ = (effectiveContention && effectiveContention.xcoLedgerBySku) || null, xt_ = 0;
if (xl_) Object.keys(xl_).forEach(function (sk) { xt_ += (xl_[sk].transfers || []).length; });
acc.factoryXco = { version: (effectiveContention && effectiveContention.xco && effectiveContention.xco.v) || null, blockedSkus: Object.keys(xb_).sort().map(function (sk) { return sk + '=' + gapStr_(xb_[sk].code); }),
transfers: xt_, ledgerBySku: xl_ };   // ledgerBySku: inline (monolithic) only; the job pre-pass returns it as xcoLedgerBySku
if (contention != null) {   // R12 P1-B: this slice's NEW run invalidations (46_ persists) + rows earlier slices of this run wrote
acc.factoryXco.invalidated = (effectiveContention && effectiveContention.invalidated) || {};
acc.factoryXco.rewrite = gapOpXcoInvalidateWritten_(sheet, contention.runDoneScopes || [], acc.factoryXco.invalidated, map, ts, harvested.calculationDate, runId, io);
}


for (s = 0; s < scopes.length; s++) {
scope = scopes[s];
var envKey = scope.company + '||' + scope.country + '||' + scope.marketplace;
var canonKey = scope.company + '||' + gapCanonCountry_(scope.country) + '||' + scope.marketplace;
var env2;
if (scopeHasAlloc[canonKey]) {
var reqBody2 = { requestId: 'GAP-OP-M-' + (scope.company + '/' + scope.country + '/' + scope.marketplace), payload: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace }, pagination: { page: 1, size: GAP_MAX_SKUS_ }, supplyAllocationByReceiver: allocMap } };
try { env2 = gapWorkspaceGetAll_(io, reqBody2, ss); } catch (e2) { env2 = gapScopeException_(e2); }
if (env2 && env2.success === true) acc.scopesReprojected++;
} else {
env2 = envByScope[envKey];
}
if (!env2 || env2.success !== true) {
acc.errors++;
acc.scopeErrors.push(gapScopeError_(envKey, env2));
continue;
}
acc.scopesCalculated++;
var calcAuthority = (env2.meta && env2.meta.calculationMonth) || '';
var lines2 = (env2.data && env2.data.lines) ? env2.data.lines : [];
var bySku = {}; lines2.forEach(function (L) { var k = gapStr_(L.sku); if (!k) return; (bySku[k] = bySku[k] || []).push(L); });
for (var sku2 in bySku) {
if (!Object.prototype.hasOwnProperty.call(bySku, sku2)) continue;
var rcKey = gapReceiverKey_(scope.company, gapCanonCountry_(scope.country), scope.marketplace, sku2);
var rc = refusedBy[rcKey], rcAll = rc ? (refusedAll[rcKey] || []) : [];
// D5-V3-R2 (review M1, OD-3): a factory pool whose reserved stock is invalid (non-numeric, negative or above current) is not
// offered (never guessed); the affected SKU is now FLAGGED - its row is BLOCKED with the warehouse(s) named - instead of
// staying READY on a silently missing pool. Inventory is never modified here.
if (!rc) { var piW = {}; (poolFacts && poolFacts.poolIssues || []).forEach(function (pi) { if (gapStr_(pi.sku) !== sku2) return; var c_ = gapStr_(pi.code) || 'FACTORY_RESERVED_STOCK_INVALID'; (piW[c_] = piW[c_] || []); if (piW[c_].indexOf(gapStr_(pi.warehouseId)) === -1) piW[c_].push(gapStr_(pi.warehouseId)); });   // b5: each pool issue keeps its own code
if (Object.keys(piW).length) rc = Object.keys(piW).sort().map(function (c_) { return c_ + ': ' + piW[c_].sort().join(','); }).join('; '); }
// Excluded listings consume no supply and must not inherit unrelated factory-pool errors.
var row = map(!gapSkippedReason_(bySku[sku2]) && rc ? [rcAll.length > 1 ? { blocked: true, blockedReason: rc, blockedReasonList: rcAll } : { blocked: true, blockedReason: rc }] : bySku[sku2], scope, sku2, calcAuthority);
if (!rc && row.calculation_status === 'READY') { var phn_ = gapOpPoolHeldNote_(poolFacts, scope, sku2, bySku[sku2]); if (phn_) row.note = row.note ? row.note + phn_ : phn_.slice(3); }   // b4
row.calculated_at = ts; row.updated_at = ts;
row.note = gapNoteFinalize_(row.note, gapNoteIdentity_((env2.meta && env2.meta.calculationDate) || '', ts, runId, gapNoteTz_(io)), row.calculation_status !== 'READY');   // D5-V3-R5G/R5H
pendingRows.push(row);
acc.written++;
if (row.calculation_status === 'READY') acc.ready++;
else if (row.calculation_status === 'BLOCKED') { acc.blocked++; gapTallyBlocked_(acc, row.note); }
else if (row.calculation_status === 'SKIPPED') acc.skipped++;
else acc.errors++;
}
}
if (typeof io.assertCanWrite === 'function') io.assertCanWrite();
gapUpsertRowsByKey_(sheet, pendingRows);
return acc;
}





function handleRecalculateOrderPlanningGapBatch_(body, io) {
if (!io) {
var opCtx = gapCalcResolveContext_('ORDER_PLANNING');
if (!opCtx.ok) return gapBatchEnvelope_(false, null, opCtx.code, opCtx.message);
io = gapMaterializationDefaultIo_(opCtx);
}
try {
var ss = io.openTarget();
var sheet = prodRequireSheet_(ss, OP_GAP_TABLE_, OP_GAP_HEADERS_);
gapOpRequireMergedSchema_(sheet);   // R12: refuse before enumerating anything (named code in the envelope)
var scopes = io.enumerateScopes ? io.enumerateScopes(ss) : gapEnumerateScopes_(ss);
var poolFacts = io.readSupplyPoolFacts ? io.readSupplyPoolFacts(ss) : gapOpReadSupplyPoolFacts_(ss, io.calcContext && io.calcContext.calculationMonth);
var opRunId = gapRunId_('ORDER_PLANNING', io);   // D5-V3-R5G: the OP batch now names its run like the Inventory batch
var acc = gapProcessOrderPlanningScopeSlice_(scopes, io, ss, sheet, poolFacts, gapOpMapFromLines_, undefined, opRunId);
var summary = { product: 'ORDER_PLANNING', materializationRunId: opRunId, totalScopes: scopes.length, scopesCalculated: acc.scopesCalculated, ready: acc.ready, blocked: acc.blocked, skipped: acc.skipped, errors: acc.errors, written: acc.written, calculatedAt: acc.calculatedAt, scopeErrors: acc.scopeErrors, allocationIssues: acc.allocationIssues, receiversConsidered: acc.receiversConsidered, scopesReprojected: acc.scopesReprojected };
return gapBatchEnvelope_(true, summary);
} catch (e) {
var token = (e && e.safetyToken) ? e.safetyToken : (e && e.schemaStatus) ? e.schemaStatus : 'GAP_BATCH_ERROR';
return gapBatchEnvelope_(false, null, token, e && e.message ? String(e.message) : String(e));
}
}







function gapReadScopeRows_(body, io, cfg) {
io = io || gapMaterializationDefaultIo_();
var reqId = (body && body.requestId) || null;
var srcRev = (typeof kmSrcRevGet_ === 'function') ? kmSrcRevGet_() : null;
try {
var payload = (body && body.payload) || body || {};
var scope = payload.scope || payload || {};
if (gapStr_(scope.inventoryCondition).toUpperCase() === 'LIKE_NEW') return gapBatchEnvelope_(false, null, 'LIKE_NEW_NOT_PLANNED', 'Like New is excluded from gap and order recommendations; no New gap row was returned');
if (scope.inventoryCondition && gapStr_(scope.inventoryCondition).toUpperCase() !== 'NEW') return gapBatchEnvelope_(false, null, 'INVALID_INVENTORY_CONDITION', 'inventoryCondition must be NEW or LIKE_NEW');
var company = gapStr_(scope.company), country = gapStr_(scope.country), marketplace = gapStr_(scope.marketplace), sku = gapStr_(scope.sku);
if (!company || !country || !marketplace) return gapBatchEnvelope_(false, null, 'INVALID_SCOPE', 'company + country + marketplace required');
var ss = io.openTarget();
var sheet = prodRequireSheet_(ss, cfg.table, cfg.headers);
var all = gapReadObjects_(ss, cfg.table);
var lc = function (v) { return gapStr_(v).toLowerCase(); };
var rows = [];
all.forEach(function (r) {
if (lc(r.company) !== lc(company) || lc(r.country) !== lc(country) || lc(r.marketplace) !== lc(marketplace)) return;
if (sku && lc(r.sku) !== lc(sku)) return;
var out = {}; for (var i = 0; i < cfg.headers.length; i++) { var h = cfg.headers[i]; out[h] = (r[h] === undefined ? null : r[h]); }
// R11: OPTIONAL contract columns are returned only when the sheet has them (absent column = key absent = legacy row; never invented)
(cfg.optionalHeaders || []).forEach(function (oh) { if (r[oh] !== undefined) out[oh] = r[oh]; });
rows.push(out);
});
var env = gapBatchEnvelope_(true, { product: cfg.product, scope: { company: company, country: country, marketplace: marketplace, sku: sku || null }, rows: rows, requestId: reqId });
env.meta.sourceRevision = srcRev;
return env;
} catch (e) {
var token = (e && e.safetyToken) ? e.safetyToken : (e && e.schemaStatus) ? e.schemaStatus : 'GAP_READ_ERROR';
return gapBatchEnvelope_(false, null, token, e && e.message ? String(e.message) : String(e));
}
}
function handleGetInventoryReplenishmentGap_(body, io) {
return gapReadScopeRows_(body, io, { product: 'INVENTORY', table: INV_GAP_TABLE_, headers: INV_GAP_HEADERS_ });
}
function handleGetOrderPlanningGap_(body, io) {
var res = gapReadScopeRows_(body, io, { product: 'ORDER_PLANNING', table: OP_GAP_TABLE_, headers: OP_GAP_HEADERS_, optionalHeaders: OP_GAP_MERGED_PRODUCTION_COLS_ });
if (res && res.success === true && res.data) {
var unr = function (code) { return { contract: 'GAP_READINESS_V1', product: 'ORDER_PLANNING', state: 'UNREADABLE', ready: false, code: code, run_id: null, cycle_key: null, job_status: null, finished_at: null, lineage: null }; };
if (typeof recGenReadGapReadiness_ !== 'function' || typeof recGenGapReadinessForRows_ !== 'function' || typeof recGenGapReadinessPublic_ !== 'function') res.data.gap_readiness = unr('GAP_JOB_STATE_MODULE_UNAVAILABLE');
else { try { res.data.gap_readiness = recGenGapReadinessPublic_(recGenGapReadinessForRows_(recGenReadGapReadiness_('ORDER_PLANNING'), res.data.rows || [], (typeof recGenProjectTz_ === 'function') ? recGenProjectTz_() : '')); }
catch (eR) { res.data.gap_readiness = unr('GAP_READINESS_EVALUATION_FAILED'); } }
}
return res;
}








var GAP_MAT_BUILD_VERSION_ = 'F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R72-AD1B-FX12D-R12CI-R13JS-BCR16-PO-MAIN-20261209-STOCK18FCZERO1-REFURB1-LISTINGFC2-BATCHWRITE1-NEWONLY1-POTIMING1-PLATFORM3PL1-ONGOINGT21-ONGOINGPERF1-GAPPROOF1';   // Registered in 01 and 63.

var OP_GAP_PRODUCTION_BASIS_NOTE_ = 'PRODUCTION_BASIS: MERGED_BATCH_V1';

var OP_GAP_MERGED_PRODUCTION_COLS_ = ['production_basis', 'production_units_per_carton',
't1_new_production_need_qty', 't1_period_use_qty', 't1_carry_out_qty', 't2_new_production_need_qty', 't2_period_use_qty', 't2_carry_out_qty',
't3_new_production_need_qty', 't3_period_use_qty', 't3_carry_out_qty', 't4_new_production_need_qty', 't4_period_use_qty', 't4_carry_out_qty',
't1_demand_qty', 't2_demand_qty', 't3_demand_qty', 't4_demand_qty'];

function gapOpMergedSchemaPreflight_(headerRow) {
var seen = {}, dup = [];
(headerRow || []).forEach(function (h) { var k = gapStr_(h); if (!k) return; if (seen[k] && dup.indexOf(k) < 0) dup.push(k); seen[k] = 1; });
var missingRequired = OP_GAP_HEADERS_.filter(function (h) { return !seen[h]; });
var missing = OP_GAP_MERGED_PRODUCTION_COLS_.filter(function (h) { return !seen[h]; });
var out = { ok: false, code: null, missing: missing, missingRequired: missingRequired, duplicates: dup.sort() };
if (dup.length) out.code = 'ORDER_PLANNING_GAP_SCHEMA_DUPLICATE_HEADER';
else if (missingRequired.length) out.code = 'ORDER_PLANNING_GAP_SCHEMA_REQUIRED_HEADER_MISSING';
else if (missing.length === OP_GAP_MERGED_PRODUCTION_COLS_.length) out.code = 'ORDER_PLANNING_GAP_SCHEMA_NOT_UPGRADED';
else if (missing.length) out.code = 'ORDER_PLANNING_GAP_SCHEMA_PARTIAL';
else out.ok = true;
return out;
}

function gapOpSchemaError_(pf) {
var detail = pf.duplicates.length ? ('duplicate header: ' + pf.duplicates.join(',')) : pf.missingRequired.length ? ('missing required: ' + pf.missingRequired.join(','))
: ('missing ' + pf.missing.length + ' of ' + OP_GAP_MERGED_PRODUCTION_COLS_.length + ' merged-production columns: ' + pf.missing.join(','));
var e = new Error(pf.code + ': order_planning_gap header manifest not ready (' + detail + '); nothing was written');
e.safetyToken = pf.code; e.schemaStatus = pf.code; e.schemaPreflight = pf;
return e;
}

function gapOpRequireMergedSchema_(sheet) {
var lastCol = sheet.getLastColumn();
var pf = gapOpMergedSchemaPreflight_(lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : []);
if (!pf.ok) throw gapOpSchemaError_(pf);
return pf;
}

function gapOpFenceProductionBasis_(o) {
if (o && gapStr_(o.production_basis) && String(o.note == null ? '' : o.note).indexOf(OP_GAP_PRODUCTION_BASIS_NOTE_) < 0) o.production_basis = '';
return o;
}

function gapBlockedNote_(lines, at) {
var first = gapStr_(lines[at] && lines[at].blockedReason) || 'BLOCKED', more = [];
for (var i = at; i < lines.length; i++) {
var L = lines[i]; if (!L || !L.blocked) continue;
[i === at ? null : L.blockedReason].concat(Array.isArray(L.blockedReasonList) ? L.blockedReasonList : []).forEach(function (r) {
r = gapStr_(r); if (r && r !== first && more.indexOf(r) === -1) more.push(r);
});
}
return more.length ? first + '; ALSO: ' + more.join('; ') : first;
}

var GAP_WS_PAGE_LIMIT_ = 200;

function gapWsPageIdentity_(env) {
var m = (env && env.meta) || {}, d = (env && env.data) || {}, p = d.pagination || {};
function v(x) { return x === undefined ? null : x; }
return JSON.stringify([v(d.scope), v(d.dataVersion), v(m.calculationDate), v(m.calculationMonth), v(m.planningCycle), v(m.siteTimeZone),
v(m.horizonFormula), v(m.warehouseAllocationVersion), v(m.recommendationWorkspaceHandlerVersion), v(m.sourceRevision), v(p.size), v(p.total), v(p.totalPages)]);
}

function gapWsPageFail_(code, page, pages, cause, message) {
var text = code + ': page ' + page + ' of ' + pages + (cause ? ' [' + cause + ']' : '') + (message ? ' - ' + message : '');
return { success: false, data: null, meta: {}, errors: [{ code: code, message: text, details: null }],
gapPagination: { code: code, page: page, totalPages: pages, cause: cause || null, message: gapStr_(message).slice(0, 300) || null } };
}

function gapWsPageCount_(n) { return (typeof n === 'number' && isFinite(n) && n >= 0 && n % 1 === 0) ? n : null; }

function gapWorkspaceGetAll_(io, reqBody, ss, internalOptions) {
var env = io.workspaceGet(reqBody, ss, internalOptions);   // page 1: a throw reaches the caller's own catch, as before
if (!env || env.success !== true) return env;
var pg = env.data && env.data.pagination;
if (!pg || typeof pg !== 'object') return env;   // no pagination block: one answer (nothing to page)
var first = Array.isArray(env.data.lines) ? env.data.lines : [];
var total = pg.total === undefined ? null : gapWsPageCount_(pg.total), pages = pg.totalPages === undefined ? null : gapWsPageCount_(pg.totalPages);
if ((pg.total !== undefined && total === null) || (pg.totalPages !== undefined && pages === null)) return gapWsPageFail_('SCOPE_PAGE_MISSING', 1, gapStr_(pg.totalPages) || '?', 'PAGINATION_UNREADABLE', 'total=' + gapStr_(pg.total) + ' totalPages=' + gapStr_(pg.totalPages));
if (pages === null) pages = 1;
if (pg.page !== undefined && Number(pg.page) !== 1) return gapWsPageFail_('SCOPE_PAGE_MISSING', 1, pages, 'PAGE_NUMBER_MISMATCH', 'asked page 1, answered page ' + gapStr_(pg.page));
if (pages <= 1) {
if (total !== null && total !== first.length) return gapWsPageFail_('SCOPE_PAGE_MISSING', 1, pages, 'LINE_COUNT_MISMATCH', 'pagination.total ' + total + ', lines ' + first.length);
return env;
}
if (pages > GAP_WS_PAGE_LIMIT_) return gapWsPageFail_('SCOPE_PAGE_LIMIT_EXCEEDED', 1, pages, null, 'limit ' + GAP_WS_PAGE_LIMIT_ + ' pages');
var size = gapWsPageCount_(pg.size);
if (total === null || size === null || size < 1 || !((pages - 1) * size < total && total <= pages * size)) return gapWsPageFail_('SCOPE_PAGE_MISSING', 1, pages, 'PAGINATION_UNREADABLE', 'total=' + gapStr_(pg.total) + ' size=' + gapStr_(pg.size) + ' totalPages=' + pages);
var identity = gapWsPageIdentity_(env), all = [], seen = {};
var basePayload = (reqBody && reqBody.payload) || {}, askSize = basePayload.pagination ? basePayload.pagination.size : undefined;
for (var p = 1; p <= pages; p++) {
var e = env;
if (p > 1) {
var body = { requestId: reqBody.requestId, payload: Object.assign({}, basePayload, { pagination: { page: p, size: askSize } }) };
try { e = io.workspaceGet(body, ss, internalOptions); }
catch (err) { return gapWsPageFail_('SCOPE_PAGE_FAILED', p, pages, 'EXCEPTION', err && err.message ? String(err.message) : String(err)); }
if (!e || e.success !== true) { var e0 = (e && e.errors && e.errors[0]) || {}; return gapWsPageFail_('SCOPE_PAGE_FAILED', p, pages, gapStr_(e0.code) || 'NO_ANSWER', e0.message); }
if (gapWsPageIdentity_(e) !== identity) return gapWsPageFail_('SCOPE_PAGE_VERSION_DRIFT', p, pages, null, 'page 1 ' + identity + ' / page ' + p + ' ' + gapWsPageIdentity_(e));
var ep = (e.data && e.data.pagination) || {};
if (Number(ep.page) !== p) return gapWsPageFail_('SCOPE_PAGE_MISSING', p, pages, 'PAGE_NUMBER_MISMATCH', 'asked page ' + p + ', answered page ' + gapStr_(ep.page));
}
var ls = (e.data && Array.isArray(e.data.lines)) ? e.data.lines : [];
var want = (p < pages) ? size : (total - size * (pages - 1));
if (ls.length !== want) return gapWsPageFail_('SCOPE_PAGE_MISSING', p, pages, 'LINE_COUNT_MISMATCH', 'expected ' + want + ' lines, got ' + ls.length);
for (var i = 0; i < ls.length; i++) {
var id = gapStr_(ls[i] && ls[i].recommendationLineId);
if (!id) return gapWsPageFail_('SCOPE_PAGE_IDENTITY_MISSING', p, pages, null, 'line ' + i + ' has no recommendationLineId');
if (seen[id]) return gapWsPageFail_('SCOPE_PAGE_REPEATED', p, pages, null, 'line ' + id + ' already answered on page ' + seen[id]);
seen[id] = p; all.push(ls[i]);
}
}
if (all.length !== total) return gapWsPageFail_('SCOPE_PAGE_MISSING', pages, pages, 'LINE_COUNT_MISMATCH', 'pagination.total ' + total + ', collected ' + all.length);
return Object.assign({}, env, { data: Object.assign({}, env.data, { lines: all, pagination: { page: 1, size: size, total: total, totalPages: pages, pagesRead: pages } }) });
}

function gapScopeError_(scopeLabel, env) {
var out = { scope: scopeLabel, code: (env && env.errors && env.errors[0] && env.errors[0].code) || 'SCOPE_CALCULATION_FAILED' };
if (env && env.gapPagination) out.pagination = env.gapPagination;   // B13: which page, and the page's own error
return out;
}

function gapOpFactoryEligibility_(pools, company) {
var ids = [], unresolved = [], fsa = (typeof KMFSA !== 'undefined' && KMFSA && typeof KMFSA.policyFor === 'function' && typeof KMFSA.isEligibleReceiver === 'function') ? KMFSA : null;
(pools || []).forEach(function (p) {
var wh = gapStr_(p && p.warehouseId); if (!wh) return;
var pol = fsa ? fsa.policyFor(gapStr_(p.sourceCountry)) : null;
if (!pol) { if (unresolved.indexOf(wh) === -1) unresolved.push(wh); return; }
if (fsa.isEligibleReceiver(pol, company) && ids.indexOf(wh) === -1) ids.push(wh);
});
return { ids: ids.sort(), unresolved: unresolved.sort() };
}

function gapOpPolicyUnresolvedIssue_(scope, unresolved, list, keyOf) {
var code = 'FACTORY_SOURCE_POLICY_UNRESOLVED';
return { scope: scope, code: code, note: code + ': ' + unresolved.join(','), message: 'factory warehouse country has no approved source policy', receiverKeys: (list || []).map(keyOf) };
}

function gapOpOverseasCover_(receivers, poolFacts) {
var byKey = {}, unknownKeys = {}, issues = [], groups = {};
function keyOf(r) { return r.key || gapReceiverKey_(r.company, r.country, r.marketplace, r.sku); }
(receivers || []).forEach(function (r) { var g = r.company + '||' + gapCanonCountry_(r.country) + '||' + r.sku; (groups[g] = groups[g] || []).push(r); });
Object.keys(groups).forEach(function (ccs) {
var list = groups[ccs], pools = (poolFacts.overseasPoolsByKey || {})[ccs] || [];
if (!pools.length) return;
var res = KMMSA.allocateMarketplaceReceiverSupply({ company: list[0].company, masterSku: list[0].sku, overseasPools: pools, receivers: list.map(function (r) {
return { company: r.company, country: r.country, marketplace: r.marketplace, sku: r.sku, demandQty: r.demandQty, allocationPriority: r.allocationPriority, requiredByDate: r.requiredByDate, eligiblePoolTypes: ['THREE_PL'] }; }) });
if (!res || res.blocked) { issues.push(gapBlockedIssue_(ccs, res, 'OVERSEAS_ALLOCATION_BLOCKED', list, keyOf)); list.forEach(function (r) { unknownKeys[keyOf(r)] = 'OVERSEAS_ALLOCATION_BLOCKED'; }); return; }
for (var k in res.byReceiver) if (Object.prototype.hasOwnProperty.call(res.byReceiver, k)) byKey[k] = (byKey[k] || 0) + (res.byReceiver[k].allocatedOverseasQty || 0);
});
return { byKey: byKey, unknownKeys: unknownKeys, issues: issues };
}

function gapOpXcoFingerprint_(pools) {
var t = (pools || []).map(function (p) { return gapStr_(p.warehouseId) + ':' + gapStr_(p.sourceCountry) + ':' + gapNum_(p.effectiveSupplyQty); }).sort().join('|');
var h = 0x811c9dc5; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
return ('00000000' + h.toString(16)).slice(-8) + '.' + t.length;
}

function gapOpUtf8Len_(t) { var n = 0; for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; } else n += 3; } return n; }

var GAP_OP_XCO_STATE_SCHEMA_ = 'gap-op-xco-state-2';

var GAP_OP_XCO_COMPAT_ = { states: ['gap-op-xco-state-2'], allocators: ['kmxco-r11-1'], policies: ['kmfsa-fb4e-r4b-r1-1'] };

function gapOpXcoRuntime_() {
return { v: (typeof KMXCO !== 'undefined' && KMXCO && typeof KMXCO.releaseCrossCompanyFactorySurplus === 'function') ? gapStr_(KMXCO.VERSION) : '',
pv: (typeof KMFSA !== 'undefined' && KMFSA && typeof KMFSA.policyFor === 'function') ? gapStr_(KMFSA.VERSION) : '' };
}

function gapOpXcoNewState_() { var rt = gapOpXcoRuntime_(); return { s: GAP_OP_XCO_STATE_SCHEMA_, v: rt.v || 'KMXCO_NOT_BUNDLED', pv: rt.pv || 'KMFSA_NOT_BUNDLED', fp: {}, dg: {}, nc: {}, blockedKeys: {} }; }

function gapOpXcoCompat_(x) {
var C = GAP_OP_XCO_COMPAT_, rt = gapOpXcoRuntime_(), tail = ' (restart required: re-run the Order Planning job)';
function bad(code, what, val) { return { code: code, note: code + ': ' + what + '=' + (gapNoteTok_(val) || '-') + tail }; }
if (!x) return { code: 'FACTORY_XCO_FINAL_STATE_MISSING', note: 'FACTORY_XCO_FINAL_STATE_MISSING: persisted factory contention has no cross-company final-pass state (re-run the Order Planning job)' };
if (C.states.indexOf(gapStr_(x.s)) === -1) return bad('FACTORY_XCO_STATE_VERSION_UNSUPPORTED', 'persisted_state', x.s);
if (C.allocators.indexOf(gapStr_(x.v)) === -1) return bad('FACTORY_XCO_ALLOCATOR_VERSION_UNSUPPORTED', 'persisted_allocator', x.v);
if (C.policies.indexOf(gapStr_(x.pv)) === -1) return bad('FACTORY_XCO_POLICY_VERSION_UNSUPPORTED', 'persisted_policy', x.pv);
if (!rt.v || C.allocators.indexOf(rt.v) === -1) return bad('FACTORY_XCO_RUNTIME_INCOMPATIBLE', 'runtime_allocator', rt.v || 'KMXCO_NOT_BUNDLED');
if (!rt.pv || C.policies.indexOf(rt.pv) === -1) return bad('FACTORY_XCO_RUNTIME_INCOMPATIBLE', 'runtime_policy', rt.pv || 'KMFSA_NOT_BUNDLED');
return null;
}

function gapOpXcoHash_(t) {
var h = 0x811c9dc5, g = 5381, i; for (i = 0; i < t.length; i++) { var ch = t.charCodeAt(i); h ^= ch; h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; g = (((g << 5) + g) ^ ch) >>> 0; }
return ('00000000' + h.toString(16)).slice(-8) + ('00000000' + g.toString(16)).slice(-8) + '.' + t.length;
}

function gapOpXcoInputDigest_(list, ovc, eligIds, calcDate) {
var rows = (list || []).map(function (r) {
var rk = r.key || gapReceiverKey_(r.company, r.country, r.marketplace, r.sku), tn = r.tierNeed;
return [rk, r.allocationPriority == null ? '-' : String(r.allocationPriority), String(gapNum_(r.demandQty)), gapStr_(r.requiredByDate),
tn ? GAP_OP_TIERS_.map(function (t) { return tn[t] == null ? 'U' : String(tn[t]); }).join(',') : 'U',
(ovc && ovc.unknownKeys && ovc.unknownKeys[rk]) ? 'U' : String((ovc && ovc.byKey && ovc.byKey[rk]) || 0)].join(':');
}).sort();
return gapOpXcoHash_(gapStr_(calcDate) + '|' + (eligIds || []).slice().sort().join(',') + '|' + rows.join('|'));
}

function gapOpXcoGuardPersisted_(c, ss, poolFacts, receivers, calcDate, scopes) {
var out = {}, k; for (k in c) if (Object.prototype.hasOwnProperty.call(c, k)) out[k] = c[k];
out.contendedSkus = {}; for (k in (c.contendedSkus || {})) if (Object.prototype.hasOwnProperty.call(c.contendedSkus, k)) out.contendedSkus[k] = c.contendedSkus[k];
out.blockedSkus = {}; for (k in (c.blockedSkus || {})) if (Object.prototype.hasOwnProperty.call(c.blockedSkus, k)) out.blockedSkus[k] = c.blockedSkus[k];
out.partition = c.partition || {};
out.invalidated = {};
var tail = ' (re-run the Order Planning job)';
function block(sk, code, note, isNew) { out.contendedSkus[sk] = 1; out.blockedSkus[sk] = { code: code, note: note }; if (isNew) out.invalidated[sk] = code; }
var x = c.xco, incompatible = gapOpXcoCompat_(x);
var disc = gapOpFindFactoryContentionCandidates_(ss, poolFacts);   // membership authority (marketplace_skus): one read per slice
if (incompatible) {   // R12 P1-A: the whole persisted state is refused - every multi-company SKU BLOCKED with the axis code
var skus = {};
Object.keys(out.contendedSkus).forEach(function (sk) { skus[sk] = 1; }); Object.keys(disc.candidateSkus || {}).forEach(function (sk) { skus[sk] = 1; });
Object.keys(skus).forEach(function (sk) { block(sk, incompatible.code, incompatible.note, true); });
return out;
}
var runInv = c.runInvalidated || {}, invAll = gapStr_(runInv['*']), shared = {};
Object.keys(out.contendedSkus).forEach(function (sk) { shared[sk] = 1; }); Object.keys(disc.candidateSkus || {}).forEach(function (sk) { shared[sk] = 1; });
Object.keys(shared).forEach(function (sk) { var ci = gapStr_(runInv[sk]) || invAll; if (ci) block(sk, 'FACTORY_XCO_RUN_INVALIDATED', 'FACTORY_XCO_RUN_INVALIDATED: ' + gapNoteTok_(ci) + ' earlier in this run' + tail, false); });
var companies = {}; (scopes || []).forEach(function (s) { if (s && gapStr_(s.company)) companies[gapStr_(s.company)] = 1; });
var coList = Object.keys(companies).sort(), bySkuCo = {};
(receivers || []).forEach(function (r) { var sk = gapStr_(r.sku); if (!sk || !((poolFacts.factoryPoolsBySku || {})[sk] || []).length) return; (bySkuCo[sk + '||' + r.company] = bySkuCo[sk + '||' + r.company] || []).push(r); });
Object.keys(c.contendedSkus || {}).forEach(function (sk) {
if (out.blockedSkus[sk]) return;
var pools = (poolFacts.factoryPoolsBySku || {})[sk] || [], fp = (x.fp || {})[sk];
if (!fp || fp !== gapOpXcoFingerprint_(pools)) { block(sk, 'FACTORY_XCO_SOURCE_FINGERPRINT_MISMATCH', 'FACTORY_XCO_SOURCE_FINGERPRINT_MISMATCH: factory stock changed after the contention pre-pass' + tail, true); return; }
var dg = (x.dg || {})[sk] || {}, drift = [];
coList.forEach(function (co) {
var list = bySkuCo[sk + '||' + co] || [];
var cur = list.length ? gapOpXcoInputDigest_(list, gapOpOverseasCover_(list, poolFacts), gapOpFactoryEligibility_(pools, co).ids, calcDate) : '';
if (cur !== gapStr_(dg[co])) drift.push(co);
});
if (drift.length) block(sk, 'FACTORY_XCO_INPUT_DRIFT', 'FACTORY_XCO_INPUT_DRIFT: ' + drift.map(gapNoteTok_).join(',') + ' decision inputs changed after the contention pre-pass' + tail, true);
});
var nc = x.nc || {};
Object.keys(disc.candidateSkus || {}).forEach(function (sk) {
if (Object.prototype.hasOwnProperty.call(c.contendedSkus || {}, sk) || out.blockedSkus[sk]) return;
var known = Object.prototype.hasOwnProperty.call(nc, sk) ? (nc[sk] || []) : null, fresh = [];
coList.forEach(function (co) { if ((bySkuCo[sk + '||' + co] || []).length && (!known || known.indexOf(co) === -1)) fresh.push(co); });
if (!known || fresh.length) block(sk, 'FACTORY_XCO_INPUT_DRIFT', 'FACTORY_XCO_INPUT_DRIFT: ' + (known ? fresh.map(gapNoteTok_).join(',') + ' now share' : 'shared factory SKU not settled by') + ' the contention pre-pass' + tail, true);
});
return out;
}

function gapOpXcoInvalidateWritten_(sheet, doneScopes, inv, map, ts, calcDate, runId, io) {
var res = { rows: 0, fromReady: 0, fromError: 0 };
if (!sheet || !doneScopes || !doneScopes.length || !inv || !Object.keys(inv).length) return res;
var done = {}; doneScopes.forEach(function (s) { done[gapStr_(s.company) + '||' + gapStr_(s.country) + '||' + gapStr_(s.marketplace)] = 1; });
var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn(); if (lastRow < 2) return res;
var ci = {}; sheet.getRange(1, 1, 1, lastCol).getValues()[0].forEach(function (h, i) { ci[gapStr_(h)] = i; });
sheet.getRange(2, 1, lastRow - 1, lastCol).getValues().forEach(function (r) {
var sku = gapStr_(r[ci.sku]), code = inv[sku] || inv['*']; if (!code) return;
var sc = { company: gapStr_(r[ci.company]), country: gapStr_(r[ci.country]), marketplace: gapStr_(r[ci.marketplace]) };
if (!done[sc.company + '||' + sc.country + '||' + sc.marketplace]) return;
var st = gapStr_(r[ci.calculation_status]); if (st === 'BLOCKED') return;
var row = map([{ blocked: true, blockedReason: 'FACTORY_XCO_RUN_INVALIDATED: ' + gapNoteTok_(code) + ' later in this run (re-run the Order Planning job)' }], sc, sku, gapStr_(r[ci.calculation_month]));
row.calculated_at = ts; row.updated_at = ts;
row.note = gapNoteFinalize_(row.note, gapNoteIdentity_(calcDate || '', ts, runId, gapNoteTz_(io)), true);
gapUpsertByKey_(sheet, row);
res.rows++; if (st === 'READY') res.fromReady++; else res.fromError++;
});
return res;
}

var GAP_OP_XCO_CONTENTION_MAX_BYTES_ = 138240;
