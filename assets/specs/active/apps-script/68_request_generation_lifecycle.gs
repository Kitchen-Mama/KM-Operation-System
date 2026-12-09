// Repeat-request generation dependency. No migration or history rewrite.
var RA10_BUILD_VERSION_ = 'PO-MAIN-20261209-68-V1';

function ra10Str_(v) { return String(v == null ? '' : v).trim(); }
// Only the explicit numeric-GMT Date.toString transport. No locale/slash-date parsing.
function ra10ExplicitGmtDate_(value) {
  if (typeof value !== 'string') return null;
  var m = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (0[1-9]|[12][0-9]|3[01]) ([1-9][0-9]{3}) ([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9]) GMT([+-])([0-9]{2})([0-5][0-9])(?: \([^()\r\n]*\))?$/.exec(value);
  if (!m) return null;
  var month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[2]);
  var year = Number(m[4]), day = Number(m[3]), offsetHour = Number(m[9]), offsetMinute = Number(m[10]);
  if (offsetHour > 14 || (offsetHour === 14 && offsetMinute !== 0)) return null;
  var wall = new Date(Date.UTC(year, month, day, Number(m[5]), Number(m[6]), Number(m[7])));
  if (wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month || wall.getUTCDate() !== day
      || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wall.getUTCDay()] !== m[1]) return null;
  var offset = (offsetHour * 60 + offsetMinute) * 60000 * (m[8] === '+' ? 1 : -1);
  return new Date(wall.getTime() - offset);
}
function ra10Month_(value, ss, timezone) {
  if (value == null || value === '') return '';
  if (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value;
  var explicit = ra10ExplicitGmtDate_(value);
  var m = recGenProjectCalendarMonth_(explicit || value, timezone === undefined ? ss.getSpreadsheetTimeZone() : timezone);
  if (!m.ok) throw new Error('INVALID_REQUEST_MONTH:' + m.error);
  return m.cycle;
}
function ra10ReadMonth_(value, ss, timezone) {
  try { return ra10Month_(value, ss, timezone); }
  catch (e) { return value; }   // read view only: unknown stays unknown, never a fabricated month
}

// Normalize only the in-memory read view. Never repair historical cells on read.
function ra10NormalizeSet_(set, ss, query) {
  var t = set[KMRDV2P.HEADER_TABLE];
  if (!t) return set;
  query = query || {};
  var cols = ['planning_cycle', 't1_month', 't2_month', 't3_month'].map(function (k) { return t.headers.indexOf(k); });
  var idCol = t.headers.indexOf('request_allocation_draft_id');
  var scopes = query.scopes || (query.businessScope ? [query.businessScope] : []);
  var cycle = query.planningCycle ? KMRDV2.normalizePlanningCycleMonthly(query.planningCycle) : '';
  var timezone = ss.getSpreadsheetTimeZone();
  t.rows = t.rows.map(function (r) {
    var copy = r.slice();
    if (query.draftId && (idCol === -1 || ra10Str_(copy[idCol]) !== query.draftId)) return copy;
    if (scopes.length && !scopes.some(function (scope) {
      return Object.keys(scope).every(function (key) {
        if (['company', 'country', 'marketplace', 'sku', 'draft_purpose'].indexOf(key) === -1 || !ra10Str_(scope[key])) return true;
        var col = t.headers.indexOf(key), value = col === -1 ? '' : ra10Str_(copy[col]);
        if (key === 'draft_purpose' && !value) value = 'regular';
        return value.toLowerCase() === ra10Str_(scope[key]).toLowerCase();
      });
    })) return copy;
    if (cols[0] !== -1) copy[cols[0]] = ra10ReadMonth_(copy[cols[0]], ss, timezone);
    if (cycle && (cols[0] === -1 || copy[cols[0]] !== cycle)) return copy;
    cols.slice(1).forEach(function (c) { if (c !== -1 && copy[c] !== '') copy[c] = ra10ReadMonth_(copy[c], ss, timezone); });
    return copy;
  });
  return set;
}
function ra10Rows_(set) {
  var t = set[KMRDV2P.HEADER_TABLE];
  return t.rows.map(function (r) {
    var o = {}; t.headers.forEach(function (h, i) { o[h] = r[i]; }); return o;
  });
}
function ra10Scope_(row) {
  var o = {};
  ['company', 'country', 'marketplace', 'sku', 'draft_purpose'].forEach(function (k) { o[k] = ra10Str_(row[k]); });
  o.draft_purpose = o.draft_purpose || 'regular';
  return o;
}
function ra10ScopeEqual_(a, b) {
  return ['company', 'country', 'marketplace', 'sku', 'draft_purpose'].every(function (k) {
    return ra10Str_(a[k] || (k === 'draft_purpose' ? 'regular' : '')).toLowerCase()
      === ra10Str_(b[k] || (k === 'draft_purpose' ? 'regular' : '')).toLowerCase();
  });
}
function ra10Generation_(id) {
  var m = /\|request_generation=([1-9][0-9]*)$/.exec(ra10Str_(id));
  return m ? Number(m[1]) : 1;
}
function ra10State_(set, scope, cycle) {
  var rows = ra10Rows_(set).filter(function (r) { return ra10Str_(r.planning_cycle) === cycle && ra10ScopeEqual_(r, scope); });
  var ids = {}, duplicate = false;
  rows.forEach(function (r) { var id = ra10Str_(r.request_allocation_draft_id); if (!id || ids[id]) duplicate = true; ids[id] = 1; });
  var active = rows.filter(function (r) { return /^(draft|site_confirmed|partially_submitted)$/.test(ra10Str_(r.status) || 'draft'); });
  var history = rows.filter(function (r) { return /^(submitted|cancelled)$/.test(ra10Str_(r.status)); });
  history.sort(function (a, b) {
    var gen = ra10Generation_(a.request_allocation_draft_id) - ra10Generation_(b.request_allocation_draft_id);
    if (gen) return gen;
    var ak = ra10Str_(a.created_at) + '|' + ra10Str_(a.request_allocation_draft_id);
    var bk = ra10Str_(b.created_at) + '|' + ra10Str_(b.request_allocation_draft_id);
    return ak < bk ? -1 : (ak > bk ? 1 : 0);
  });
  return { rows: rows, active: active, history: history, duplicate: duplicate,
    base: history.length ? ra10Str_(history[history.length - 1].request_allocation_draft_id) : '' };
}
function ra10PropertyKey_(kind, value) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return 'RA10_' + kind + '_' + digest.map(function (v) { return ('0' + ((v + 256) % 256).toString(16)).slice(-2); }).join('');
}
function ra10ScopeIdentity_(scope, cycle) {
  return JSON.stringify([cycle].concat(['company', 'country', 'marketplace', 'sku', 'draft_purpose'].map(function (k) {
    return ra10Str_(scope[k] || (k === 'draft_purpose' ? 'regular' : '')).toLowerCase();
  })));
}
function ra10Reservation_(scope, cycle, base) {
  var binding = JSON.stringify([ra10ScopeIdentity_(scope, cycle), base]);
  var key = ra10PropertyKey_('BASE', binding), props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(key), value = raw ? JSON.parse(raw) : null;
  if (value && value.binding !== binding) throw new Error('GENERATION_RESERVATION_CONFLICT');
  return { key: key, binding: binding, value: value, props: props };
}
function ra10Target_(set, scope, cycle, base, hasBase) {
  var state = ra10State_(set, scope, cycle);
  if (state.duplicate || state.active.length > 1) return { error: 'BLOCKED_CONFLICT' };
  if (!hasBase && state.history.length) return { error: 'CREATION_BASE_REQUIRED' };
  if (hasBase) {
    var res = ra10Reservation_(scope, cycle, base).value;
    if (res) {
      var target = state.rows.filter(function (r) { return ra10Str_(r.request_allocation_draft_id) === res.id; });
      if (target.length && /^(submitted|cancelled)$/.test(ra10Str_(target[0].status))) return { error: 'CREATION_BASE_ALREADY_USED' };
      if (state.active.length && ra10Str_(state.active[0].request_allocation_draft_id) !== res.id) return { error: 'STALE_CREATION_BASE' };
      return { state: state, draft: target[0] || null, reservation: res };
    }
    if (base !== state.base) return { error: 'STALE_CREATION_BASE' };
  }
  return { state: state, draft: state.active[0] || null };
}

// Called only UNDER rpoFlatLockedApply_'s ScriptLock, before canonical applyFlat.
function ra10PreparePlan_(ss, built, plan, opts) {
  var scope = ra10Scope_(plan.row), cycle = ra10Month_(plan.row.planning_cycle, ss);
  var set = ra10NormalizeSet_({ request_order_allocation_drafts: {
    headers: built.set[KMRDV2P.HEADER_TABLE].headers,
    rows: built.set[KMRDV2P.HEADER_TABLE].rows
  } }, ss, { businessScope: scope, planningCycle: cycle });
  var state = ra10State_(set, scope, cycle);
  function reject(reason) { return { runStatus: 'CONFLICT', conflict: true, wrote: false, reason: reason, writeOutcome: 'WRITE_REJECTED' }; }
  if (state.duplicate || state.active.length > 1) return reject('BLOCKED_CONFLICT');
  if (plan.op !== 'INSERT') {
    var current = KMRDV2P.loadFlatById(set, plan.draftId);
    if (!current.row) return reject('DRAFT_NOT_FOUND');
    if (/^(submitted|cancelled)$/.test(ra10Str_(current.row.status))) return reject('IMMUTABLE_TERMINAL_STATUS');
    return null;
  }
  if (Object.keys(scope).some(function (k) { return /\||::/.test(scope[k]); })) return reject('AMBIGUOUS_SCOPE_IDENTITY');
  if (state.active.length) return reject('ACTIVE_DRAFT_APPEARED');
  var hasBase = opts && opts.explicitCreation === true;
  if (state.history.length && !hasBase) return reject('EXPLICIT_NEW_REQUEST_REQUIRED');
  var base = hasBase ? ra10Str_(opts.creationBaseId) : '';
  var target = ra10Target_(set, scope, cycle, base, hasBase);
  if (target.error) return reject(target.error);
  var reservation = ra10Reservation_(scope, cycle, base), value = reservation.value;
  if (!value) {
    var identity = ra10ScopeIdentity_(scope, cycle), counterKey = ra10PropertyKey_('COUNTER', identity);
    var raw = reservation.props.getProperty(counterKey), counter = raw ? JSON.parse(raw) : { binding: identity, counter: 0 };
    if (counter.binding !== identity || !Number.isSafeInteger(counter.counter) || counter.counter < 0) throw new Error('GENERATION_COUNTER_INVALID');
    var maximum = state.rows.reduce(function (n, r) { return Math.max(n, ra10Generation_(r.request_allocation_draft_id)); }, 0);
    var generation = Math.max(counter.counter, maximum, state.history.length) + 1;
    if (!Number.isSafeInteger(generation)) throw new Error('GENERATION_COUNTER_EXHAUSTED');
    var canonical = KMRDV2.draftId(scope, cycle);
    value = { binding: reservation.binding, id: canonical + (generation === 1 ? '' : '|request_generation=' + generation), generation: generation };
    // Reserve BEFORE row I/O. A crash may leave a gap, never an identity reused for another order.
    reservation.props.setProperty(counterKey, JSON.stringify({ binding: identity, counter: generation }));
    reservation.props.setProperty(reservation.key, JSON.stringify(value));
  }
  var collision = KMRDV2P.loadFlatById(built.set, value.id);
  if (collision.status !== 'NOT_FOUND') return reject('GENERATION_ID_COLLISION');
  plan.draftId = value.id; plan.row.request_allocation_draft_id = value.id;
  plan.calculationRunId = 'RUN::' + value.id + '::v' + plan.draftVersion;
  plan.row.calculation_run_id = plan.calculationRunId;
  return null;
}

// 13_ still owns IDs, validation, locking, execution-key reuse and rollback.
// Batch only its already-constructed objects: one header read and one append range per table.
function ra10AppendObjects_(sheet, objects) {
  if (!objects.length) return;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(ra10Str_);
  var values = objects.map(function (o) { return headers.map(function (h) { return o[h] == null ? '' : o[h]; }); });
  ['request_month', 'source_month'].forEach(function (k) {
    var c = headers.indexOf(k); if (c !== -1) sheet.getRange(sheet.getLastRow() + 1, c + 1, values.length, 1).setNumberFormat('@');
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, headers.length).setValues(values);
}
function ra10NormalizeObjectMonths_(rows, name, ss) {
  var fields = name === 'request_order_allocation_drafts' ? ['planning_cycle', 't1_month', 't2_month', 't3_month']
    : name === 'request_order_lines' ? ['request_month'] : name === 'request_order_line_sources' ? ['source_month'] : [];
  if (!fields.length) return rows;
  var timezone;
  return rows.map(function (r) {
    var copy = {}; Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
    fields.forEach(function (k) {
      // Native Dates and explicit numeric-GMT transports have one calendar interpretation.
      // Other values stay raw so the selected positive-tier guard can refuse them by name.
      if (copy[k] != null && copy[k] !== '' && !(typeof copy[k] === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(copy[k]))) {
        if (timezone === undefined) timezone = ss.getSpreadsheetTimeZone();
        copy[k] = ra10ReadMonth_(copy[k], ss, timezone);
      }
    });
    return copy;
  });
}
function ra10ReadbackContext_(ss, query) {
  var built = rprBuildSheetSet_(ss, [KMRDV2P.HEADER_TABLE]), gapAll = null;
  ra10NormalizeSet_(built.set, ss, query);
  try { gapAll = gapReadObjects_(ss, OP_GAP_TABLE_); } catch (e) { gapAll = null; }
  return { built: built, gapAll: gapAll, snapshotOpts: recGenSnapshotOpts_(ss) };
}
function ra10FormatMonths_(sheet, headers, start, count) {
  ['t1_month', 't2_month', 't3_month'].forEach(function (k) {
    var c = headers.indexOf(k); if (c !== -1) sheet.getRange(start, c + 1, count, 1).setNumberFormat('@');
  });
}
function ra10CreationBases_(set, scope, sku, cycle) {
  var groups = {}, out = [];
  ra10Rows_(set).forEach(function (r) {
    if (['company', 'country', 'marketplace'].some(function (k) { return ra10Str_(r[k]).toLowerCase() !== ra10Str_(scope[k]).toLowerCase(); })) return;
    if (sku && ra10Str_(r.sku) !== sku) return;
    if (cycle && ra10Str_(r.planning_cycle) !== cycle) return;
    if ((ra10Str_(r.draft_purpose) || 'regular') !== 'regular') return;
    var sc = ra10Scope_(r), pc = ra10Str_(r.planning_cycle), key = ra10ScopeIdentity_(sc, pc);
    if (groups[key]) return;
    groups[key] = true;
    var state = ra10State_(set, sc, pc);
    out.push({ sku: sc.sku, planning_cycle: pc, creation_base_id: state.base });
  });
  if (sku && cycle && !out.length) out.push({ sku: sku, planning_cycle: cycle, creation_base_id: '' });
  return out.sort(function (a, b) { return (a.sku + a.planning_cycle).localeCompare(b.sku + b.planning_cycle); });
}

// Same canonical per-draft submit operation, but one lock/read/delta for the proven workset.
// In-memory planning failure writes nothing; physical partial failure remains unknown and reconcilable.
function ra10SubmitBatch_(ids, buckets, actor) {
  rpoBundle_(); rpoFlatBundle_();
  var ss = SpreadsheetApp.getActiveSpreadsheet(), lock = LockService.getScriptLock(), started = false;
  try { rpoFlatSchemaGate_(ss); }
  catch (e) { return { success: false, error: String(e.message || e), zero_write: true, stage: 'schema_validation' }; }
  if (!lock.tryLock(30000)) return { success: false, error: 'LOCK_NOT_ACQUIRED', zero_write: true };
  try {
    var tables = rpoFlatTables_(), built = rprBuildSheetSet_(ss, tables), before = {}, results = [], count = 0;
    tables.forEach(function (name) { before[name] = built.set[name].rows.map(function (r) { return r.slice(); }); });
    var unique = ids.map(ra10Str_).filter(function (id, i, a) { return id && a.indexOf(id) === i; });
    function load(id) {
      var view = {}; view[KMRDV2P.HEADER_TABLE] = { headers: built.set[KMRDV2P.HEADER_TABLE].headers, rows: built.set[KMRDV2P.HEADER_TABLE].rows };
      return KMRDV2P.loadFlatById(ra10NormalizeSet_(view, ss, { draftId: id }), id);
    }
    for (var i = 0; i < unique.length; i++) {
      var id = unique[i], existing = load(id);
      if (existing.row && existing.row.status === 'submitted') { results.push({ draftId: id, success: true, outcome: 'ALREADY_SUBMITTED' }); continue; }
      var result = KMRDV2P.submitMonthlyFlat({ draftId: id, buckets: buckets, actor: actor, now: procurementTimestamp_() }, {
        loadById: load,
        lockedApply: function (plan, token, opts) {
          var refusal = ra10PreparePlan_(ss, built, plan, opts || {});
          return refusal || KMRDV2P.applyFlat(built.set, plan, token, opts || {});
        }
      });
      results.push({ draftId: id, success: result.success, outcome: result.outcome, headerStatus: result.headerStatus });
      if (!result.success) return { success: false, error: result.error || 'ALLOCATION_TRANSITION_REJECTED', zero_write: true, data: { results: results } };
      if (result.wrote) count++;
    }
    started = true;
    var written = rpoKeyedDeltaWrite_(built.meta, built.set, before, tables);
    if (!written.verified) return { success: false, error: 'ALLOCATION_TRANSITION_UNVERIFIED', zero_write: false, data: { requires_reconciliation: true } };
    return { success: true, data: { submitted: count, model: 'flat_v2', results: results } };
  } catch (e2) {
    return { success: false, error: String(e2.message || e2), zero_write: !started, data: { requires_reconciliation: started } };
  } finally { lock.releaseLock(); }
}
