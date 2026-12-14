const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..');
const baseRoot = process.env.BASE_MAIN_ROOT;
const resolve = p => fs.existsSync(path.join(root, p)) || !baseRoot ? path.join(root, p) : path.join(baseRoot, p);
const { extract } = require(resolve('assets/tests/ad4/extract.cjs'));
const candidate = 'assets/specs/active/apps-script/';
const active = 'assets/specs/active/apps-script/';
const read = p => fs.readFileSync(resolve(p), 'utf8');
const bundle = read(active + '90_generated_supply_planning_bundle.gs');
const filenames = ['13_procurement_handlers.gs', '15_request_allocation_handlers.gs', '24_recommendation_orchestrator.gs',
  '47_api_v1_recommendation_generation.gs', '66_api_v1_request_order_send.gs', '68_request_generation_lifecycle.gs'];
const sources = Object.fromEntries(filenames.map(n => [n, read(candidate + n)]));
const cycle = '2026-12';
const scope = { company: 'ResTW', country: 'UK', marketplace: 'Amazon', sku: 'GA0450-M', draft_purpose: 'regular' };
const payload = extra => ({ planning_cycle: cycle, scope, tier: 'T2', request_month: '2027-02', order_qty: 2000,
  units_per_carton: 10, creation_base_id: '', ...extra });

function host(options = {}) {
  let locked = false, writes = 0, formats = 0, appendCalls = 0, ranges = 0;
  const sheets = {}, properties = {}, faults = {}, events = [];
  function sheet(name, headers) {
    const grid = [headers.slice()], text = new Set();
    const sh = {
      grid, name, getName: () => name, getLastRow: () => grid.length, getLastColumn: () => grid[0].length,
      getDataRange: () => ({ getValues: () => grid.map(r => r.slice()) }),
      getRange(r, c, nr = 1, nc = 1) {
        return {
          setNumberFormat(fmt) { formats++; if (fmt === '@' && !(options.ignoreMonthFormats && /^t[123]_month$/.test(grid[0][c - 1]))) {
            for (let y = 0; y < nr; y++) for (let x = 0; x < nc; x++) text.add(`${r + y},${c + x}`);
          } return this; },
          setValues(values) {
            writes++; ranges++; events.push({ name, r, nr, values });
            if (faults.beforeWrite === name) { delete faults.beforeWrite; throw Error('injected before write'); }
            for (let y = 0; y < nr; y++) {
              grid[r + y - 1] ||= Array(grid[0].length).fill('');
              for (let x = 0; x < nc; x++) {
                let v = values[y][x];
                if (!text.has(`${r + y},${c + x}`) && typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) v = new Date(v + '-01T00:00:00+08:00');
                grid[r + y - 1][c + x - 1] = v;
              }
            }
            if (faults.afterWrite === name) { delete faults.afterWrite; throw Error('injected after write'); }
            return this;
          },
          getValues: () => Array.from({ length: nr }, (_, y) => Array.from({ length: nc }, (_, x) => grid[r + y - 1]?.[c + x - 1] ?? '')),
          getValue() { return this.getValues()[0][0]; },
          setValue(v) { return this.setValues([[v]]); }
        };
      },
      appendRow(row) { appendCalls++; sh.getRange(grid.length + 1, 1, 1, grid[0].length).setValues([row]); },
      deleteRow(r) { writes++; grid.splice(r - 1, 1); }
    };
    sheets[name] = sh; return sh;
  }
  const ss = { getSheetByName: n => sheets[n] || null, getSpreadsheetTimeZone: () => 'Asia/Taipei', getId: () => 'TEST' };
  const props = {
    getProperty: k => properties[k] ?? null,
    setProperty(k, v) { if (!locked) throw Error('reservation outside lock'); if (faults.propWrite) { delete faults.propWrite; throw Error('property failed'); } properties[k] = v; },
    deleteProperty: k => { delete properties[k]; }
  };
  const c = vm.createContext({ console, Date, JSON, Number, String, Math, Object, Array,
    PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => ({ tryLock() {
      if (faults.onLock) { const f = faults.onLock; delete faults.onLock; f(); }
      if (locked || faults.lock) return false; locked = true; return true;
    }, releaseLock() { locked = false; }, hasLock: () => locked }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_, value) => [...crypto.createHash('sha256').update(value).digest()],
      getUuid: () => crypto.randomUUID(), formatDate: (date, tz, format) => {
        assert.equal(tz, 'Asia/Taipei'); assert.equal(format, 'yyyy-MM');
        return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 7);
      } },
    jsonResponse_: o => o, requestOrderDraftV2FlatCutoverEnabled_: () => true
  });
  vm.runInContext(bundle, c, { filename: 'actual-generated-bundle.gs' });
  for (const n of filenames) vm.runInContext(sources[n], c, { filename: n });
  vm.runInContext(read(active + '23_recommendation_persistence_repository.gs'), c);
  sheet('request_order_allocation_drafts', c.KMRDV2.V2_HEADERS);
  sheet(c.KMPR.RUN_JOURNAL_TABLE, c.KMPR.RUN_JOURNAL_HEADERS);
  for (const [n, key] of [['request_orders', 'REQUEST_ORDERS_HEADERS_'], ['request_order_lines', 'REQUEST_ORDER_LINES_HEADERS_'],
    ['request_order_line_sources', 'REQUEST_ORDER_LINE_SOURCES_HEADERS_']]) sheet(n, c[key]);
  c.procurementEnsureSheet_ = (_, name, headers) => {
    const sh = sheets[name]; assert.ok(sh, name + ' not provisioned');
    for (const h of headers) assert.ok(sh.grid[0].includes(h), name + ': missing ' + h);
    return sh;
  };
  c.sheetEnsureColumns_ = () => {};
  c.procurementTimestamp_ = () => '2026-12-08 15:00:00';
  // Exercise the real schema gate's invocation, with the environmental spreadsheet policy injected.
  c.KMPW.assertAuthorizedSchemasReady = () => { if (faults.schema) throw Error('SCHEMA_REJECTED'); return { ready: true }; };
  c.gapReadObjects_ = (_, name) => rows(name);
  c.recGenEnumerateEligibleGapRows_ = () => [{ sku: scope.sku }];
  function rows(name = 'request_order_allocation_drafts') {
    const grid = sheets[name].grid;
    return grid.slice(1).map(r => Object.fromEntries(grid[0].map((h, i) => [h, r[i]])));
  }
  function seed(row) { sheets.request_order_allocation_drafts.grid.push(c.KMRDV2.V2_HEADERS.map(k => row[k] ?? '')); }
  function draft(overrides = {}) {
    return { ...c.KMRDV2.projectFlatDraftRow({ scope, planningCycle: cycle, tiers: { T1: { month: '2027-01' },
      T2: { month: '2027-02', orderQty: 2000 }, T3: { month: '2027-03' } }, unitsPerCarton: 10, actor: 'user', now: '2026-12-08' }), ...overrides };
  }
  function submit(id) { return c.rpoSubmitMonthlyFlatResult_(id, null, 'user'); }
  function ensure(p = {}) { return c.handleRequestOrderAllocationDraftEnsureAndEdit_({ payload: payload(p) }); }
  return { c, ss, sheets, rows, seed, draft, submit, ensure, faults, properties, events, sheet,
    writes: () => writes, formats: () => formats, appendCalls: () => appendCalls, ranges: () => ranges };
}

test('JP locked submitted-history refusal keeps its exact zero-write reason through job summarization', () => {
  const h=host();h.seed(h.draft({status:'submitted',t1_order_qty:510,generation_type:'user_created'}));
  const bytes=JSON.stringify(h.sheets.request_order_allocation_drafts.grid),before=h.writes();
  const built={set:{request_order_allocation_drafts:{headers:h.c.KMRDV2.V2_HEADERS,rows:h.sheets.request_order_allocation_drafts.grid.slice(1)}}};
  const refusal=h.c.ra10PreparePlan_(h.ss,built,{op:'INSERT',row:h.draft(),draftId:'unused'},{});
  assert.equal(refusal.reason,'EXPLICIT_NEW_REQUEST_REQUIRED');assert.equal(refusal.wrote,false);
  const mapped=h.c.recGenSummarizeDraftResult_(scope.sku,{success:false,data:{resultShape:'FLAT_V2',outcome:'CONFLICT',wrote:false,result:refusal}});
  assert.equal(mapped.status,'BLOCKED_CONFLICT');assert.equal(mapped.code,'EXPLICIT_NEW_REQUEST_REQUIRED');
  const unknown=h.c.recGenSummarizeDraftResult_(scope.sku,{success:false,data:{resultShape:'FLAT_V2',outcome:'CONFLICT',wrote:false,result:{...refusal,writeOutcome:'WRITE_COMMITTED_READBACK_FAILED'}}});
  assert.equal(unknown.code,'WRITE_COMMITTED_READBACK_FAILED');
  const token=h.c.recGenSummarizeDraftResult_(scope.sku,{success:false,data:{resultShape:'FLAT_V2',outcome:'CONFLICT',wrote:false,result:{...refusal,reason:'TOKEN_MISMATCH'}}});
  assert.equal(token.code,'TOKEN_MISMATCH');
  assert.equal(h.writes(),before);assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid),bytes);
});

test('actual ensureAndEdit creates and verifies T2=2000 with native Date cells; no phantom success', () => {
  const h = host({ ignoreMonthFormats: true }), r = h.ensure();
  assert.equal(r.success, true, JSON.stringify(r)); assert.equal(r.data.verified, true);
  assert.equal(h.rows()[0].t2_order_qty, 2000); assert.equal(h.rows()[0].t1_order_qty, 0);
  assert.equal(h.rows()[0].t3_order_qty, 0); assert.ok(h.rows()[0].t2_month instanceof Date);
  assert.equal(h.c.recGenFlatReadback_(h.ss, scope, scope.sku, cycle).data.draft.tiers[1].month, '2027-02');
});

test('new rows format all three months as text; retry reuses one identity and exact quantity', () => {
  const h = host(), first = h.ensure(); assert.equal(first.success, true, JSON.stringify(first));
  assert.equal(h.rows()[0].t2_month, '2027-02');
  const second = h.ensure(); assert.equal(second.success, true, JSON.stringify(second));
  assert.equal(second.data.request_allocation_draft_id, first.data.request_allocation_draft_id);
  assert.equal(h.rows().length, 1); assert.equal(h.rows()[0].t2_recommended_qty, 0);
});

test('same quantity in same cycle creates successor only after explicit authoritative predecessor; history immutable', () => {
  const h = host(), first = h.ensure(); assert.equal(first.success, true, JSON.stringify(first));
  const id = first.data.request_allocation_draft_id; assert.equal(h.submit(id).success, true);
  const history = h.rows()[0], bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid[1]);
  const rb = h.c.handleGetActiveRequestOrderDraftReadback_({ scope: { ...scope, planningCycle: cycle } });
  assert.equal(rb.data.status, 'NO_ACTIVE_DRAFT'); assert.equal(rb.data.draft, null);
  assert.equal(rb.data.historicalSubmitted, true); assert.equal(rb.data.creation_base_id, id);
  const missing = payload(); delete missing.creation_base_id;
  const before = h.writes(); assert.equal(h.c.handleRequestOrderAllocationDraftEnsureAndEdit_(missing).code, 'CREATION_BASE_REQUIRED');
  assert.equal(h.writes(), before);
  const second = h.ensure({ creation_base_id: rb.data.creation_base_id });
  assert.equal(second.success, true, JSON.stringify(second));
  assert.match(second.data.request_allocation_draft_id, /\|request_generation=2$/);
  assert.notEqual(second.data.request_allocation_draft_id, id); assert.equal(h.rows().length, 2);
  assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid[1]), bytes);
  assert.deepEqual(h.rows()[0], history);
  assert.equal(h.submit(second.data.request_allocation_draft_id).success, true);
  const w = h.writes(); assert.equal(h.ensure({ creation_base_id: id }).code, 'CREATION_BASE_ALREADY_USED');
  assert.equal(h.ensure().code, 'CREATION_BASE_ALREADY_USED'); assert.equal(h.writes(), w);
});

test('multiple old submitted rows do not become an active ambiguity or get rewritten', () => {
  const h = host(); h.seed(h.draft({ request_allocation_draft_id: 'RAD-OLD-A', status: 'submitted', created_at: '2026-12-01' }));
  h.seed(h.draft({ request_allocation_draft_id: 'RAD-OLD-B', status: 'submitted', created_at: '2026-12-02' }));
  const bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid);
  const rb = h.c.recGenFlatReadback_(h.ss, scope, '', cycle);
  assert.equal(rb.data.drafts.length, 0); assert.deepEqual(Array.from(rb.data.noDraftSkus), [scope.sku]);
  assert.deepEqual(Array.from(rb.data.historicalSubmittedSkus), [scope.sku]);
  assert.equal(rb.data.creationBases[0].creation_base_id, 'RAD-OLD-B');
  const r = h.ensure({ creation_base_id: 'RAD-OLD-B' }); assert.equal(r.success, true, JSON.stringify(r));
  assert.match(r.data.request_allocation_draft_id, /request_generation=3$/);
  assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid.slice(0, 3)), bytes);
});

test('race at actual creation lock reuses competing active draft, never creates two generations', () => {
  const h = host(); let nested;
  h.faults.onLock = () => { nested = h.ensure({ order_qty: 1100 }); };
  const outer = h.ensure({ order_qty: 2100 });
  assert.equal(nested.success, true, JSON.stringify(nested)); assert.equal(outer.success, true, JSON.stringify(outer));
  assert.equal(h.rows().length, 1); assert.equal(h.rows()[0].t2_order_qty, 2100);
  assert.equal(nested.data.request_allocation_draft_id, outer.data.request_allocation_draft_id);
});

test('two active drafts, including legacy/case-variant identities, fail closed without writes', () => {
  const h = host(); h.seed(h.draft()); h.seed(h.draft({ request_allocation_draft_id: 'RAD-SECOND', company: 'restw' }));
  const before = h.writes(); assert.equal(h.ensure().code, 'BLOCKED_CONFLICT'); assert.equal(h.writes(), before);
});

test('canonical writer rechecks terminal state and optimistic token under lock', () => {
  const h = host(); const r = h.ensure(); assert.equal(r.success, true);
  const id = r.data.request_allocation_draft_id, token = h.c.rpoFlatTokenForDraft_(h.ss, id).expectedToken;
  assert.equal(h.ensure({ order_qty: 2500 }).success, true);
  const before = h.writes();
  const edit = h.c.raeeEditMonthlyWithMonth_({ draftId: id, expectedToken: token,
    edits: [{ naturalKey: { request_bucket: 'T2', request_month: '2027-02' }, fields: { order_qty: 9 } }] });
  assert.equal(edit.success, false); assert.equal(h.writes(), before);
  h.submit(id); const w = h.writes();
  const terminal = h.c.raeeEditMonthlyWithMonth_({ draftId: id,
    edits: [{ naturalKey: { request_bucket: 'T1', request_month: '2027-01' }, fields: { order_qty: 9 } }] });
  assert.equal(terminal.success, false); assert.equal(h.writes(), w);
});

test('partial create/journal failure reserves the same successor identity and retry edits it', () => {
  const h = host(); h.seed(h.draft({ status: 'submitted' })); const base = h.rows()[0].request_allocation_draft_id;
  h.faults.beforeWrite = h.c.KMPR.RUN_JOURNAL_TABLE;
  const r = h.ensure({ creation_base_id: base }); assert.equal(r.success, false); assert.equal(r.zero_write, false);
  assert.equal(h.rows().length, 2); assert.equal(h.rows()[1].t2_order_qty, 0);
  const id = h.rows()[1].request_allocation_draft_id;
  const retry = h.ensure({ creation_base_id: base }); assert.equal(retry.success, true, JSON.stringify(retry));
  assert.equal(retry.data.request_allocation_draft_id, id); assert.equal(h.rows().length, 2); assert.equal(h.rows()[1].t2_order_qty, 2000);
});

test('reservation before row failure is durable; retry uses same ID, schema/lock/invalid inputs are zero-write', () => {
  const h = host(); h.faults.beforeWrite = 'request_order_allocation_drafts';
  assert.equal(h.ensure().success, false); assert.equal(h.rows().length, 0);
  const reserved = Object.values(h.properties).map(JSON.parse).find(x => x.id).id;
  assert.equal(h.ensure().data.request_allocation_draft_id, reserved);
  for (const input of [{ order_qty: '' }, { order_qty: null }, { order_qty: -1 }, { tier: 'T4' }, { planning_cycle: '2026/12' }]) {
    const w = h.writes(); assert.equal(h.ensure(input).success, false); assert.equal(h.writes(), w);
  }
  const other = host(); other.faults.schema = true; assert.equal(other.ensure().success, false); assert.equal(other.writes(), 0);
  other.faults.schema = false; other.faults.lock = true; assert.equal(other.ensure().success, false); assert.equal(other.writes(), 0);
});

test('committed create readback failure is surfaced; no edit continues blindly', () => {
  const h = host(), real = h.c.rpoFlatVerifyWrittenRows_;
  h.c.rpoFlatVerifyWrittenRows_ = (...args) => { real(...args); args[5].verified = false; };
  const r = h.ensure(); assert.equal(r.success, false); assert.equal(r.code, 'ALLOCATION_DRAFT_CREATE_UNVERIFIED');
  assert.equal(r.zero_write, false); assert.equal(h.rows()[0].t2_order_qty, 0);
  h.c.rpoFlatVerifyWrittenRows_ = real; assert.equal(h.ensure().success, true); assert.equal(h.rows().length, 1);
});

test('AI refresh cannot reopen submitted history or mint successor automatically', () => {
  const h = host(); h.seed(h.draft({ status: 'submitted' })); const bytes = JSON.stringify(h.rows()), w = h.writes();
  const r = h.c.rpoGenerateMonthlyFlatResult_({ recommendationType: 'MONTHLY_ORDER', planningCycle: cycle, businessScope: scope,
    facts: { ready: true, lines: [{ request_bucket: 'T2', request_month: '2027-02', recommended_qty: 2000 }] } });
  assert.equal(r.success, false); assert.equal(r.data.result.reason, 'EXPLICIT_NEW_REQUEST_REQUIRED');
  const mapped = h.c.recGenSummarizeDraftResult_(scope.sku, r);
  assert.equal(mapped.status, 'BLOCKED_CONFLICT'); assert.equal(mapped.code, 'EXPLICIT_NEW_REQUEST_REQUIRED');
  assert.equal(h.writes(), w); assert.equal(JSON.stringify(h.rows()), bytes);
});

function sendIo(h, options = {}) {
  let clock = 1000, calls = 0;
  const store = {}, tables = { request_orders: [], request_order_lines: [], request_order_line_sources: [] };
  const io = {
    now: () => ++clock, openDb: () => h.ss,
    readTable: (_, name) => name === 'request_order_allocation_drafts' ? h.rows() :
      name === 'sku_details' ? h.rows().map(r => ({ sku: r.sku, series: r.sku === 'B' ? 'BETA' : r.sku === 'C' ? 'GAMMA' : 'ALPHA', units_per_carton: 10 })) : tables[name] || [],
    propGet: k => store[k] ?? null, propSet: (k, v) => { store[k] = String(v); return true; }, propDelete: k => { delete store[k]; return true; },
    withCasLock: f => ({ locked: true, value: f() }),
    createRequestOrderDraft(body) {
      calls++; clock += options.writeMs || 0;
      const key = h.c.roExecutionKey_(body.company, body.planning_cycle, body.series, body.lines.map(l => l.request_allocation_draft_id));
      const prior = tables.request_orders.find(r => r.source_ref_id === key);
      if (prior) return { success: true, data: { request_order_id: prior.request_order_id, request_order_no: prior.request_order_no, reused: true, execution_key: key } };
      const id = 'RO-' + calls, no = 'REQ-' + calls;
      for (const [i, l] of body.lines.entries()) {
        const lid = id + '-L' + i;
        tables.request_order_lines.push({ ...l, request_order_id: id, request_order_line_id: lid });
        tables.request_order_line_sources.push({ ...l, request_order_id: id, request_order_line_id: lid,
          request_order_line_source_id: lid + '-S', tier_type: l.request_bucket, source_month: l.request_month });
      }
      tables.request_orders.push({ request_order_id: id, request_order_no: no, source_ref_id: key,
        total_qty: body.lines.reduce((s, l) => s + Number(l.requested_qty), 0), total_sku: new Set(body.lines.map(l => l.sku)).size });
      if (options.responseLost) { options.responseLost = false; throw Error('response lost after commit'); }
      return { success: true, data: { request_order_id: id, request_order_no: no, reused: false, execution_key: key } };
    },
    submitAllocationDrafts(body) {
      if (options.transitionFails) return { success: false, error: 'injected transition failure' };
      return h.c.handleSubmitRequestOrderAllocationDrafts_(body);
    },
    store, tables, calls: () => calls, resetClock: () => { clock = 1000; }
  };
  return io;
}
function sendPayload(h) {
  const ids = h.rows().filter(r => r.status !== 'submitted' && r.status !== 'cancelled' && [1, 2, 3].some(n => Number(r['t' + n + '_order_qty']) > 0))
    .map(r => r.request_allocation_draft_id).sort();
  return { planning_cycle: cycle, tier_scope: 'ALL', allocation_draft_ids: ids };
}
function preview(h, io, p) { return h.c.handleRequestOrderSendOrchestrate_({ ...p, mode: 'preview' }, io); }
function execute(h, io, p, sum, extra = {}) { io.resetClock(); return h.c.handleRequestOrderSendOrchestrate_({ ...p, mode: 'execute', confirmed_checksum: sum, ...extra }, io); }

test('Send same qty/same cycle uses different generation keys, distinct RO/source lineage; retries exactly once', () => {
  const h = host(); const first = h.ensure(); assert.equal(first.success, true);
  const io = sendIo(h), p1 = sendPayload(h), pv1 = preview(h, io, p1); assert.equal(pv1.success, true, JSON.stringify(pv1));
  const sent1 = execute(h, io, p1, pv1.data.confirm_with_checksum); assert.equal(sent1.success, true, JSON.stringify(sent1));
  assert.equal(sent1.data.status, 'COMPLETED'); assert.equal(io.tables.request_orders.length, 1);
  const old = JSON.stringify(h.rows()[0]);
  const id1 = first.data.request_allocation_draft_id;
  assert.equal(h.ensure({ creation_base_id: id1 }).success, true);
  const p2 = sendPayload(h), pv2 = preview(h, io, p2); assert.equal(pv2.success, true, JSON.stringify(pv2));
  assert.notEqual(pv2.data.orchestration_key, pv1.data.orchestration_key);
  const replay = execute(h, io, p1, pv1.data.confirm_with_checksum);
  assert.equal(replay.data.status, 'ALREADY_COMPLETED'); assert.equal(io.tables.request_orders.length, 1);
  const sent2 = execute(h, io, p2, pv2.data.confirm_with_checksum); assert.equal(sent2.success, true, JSON.stringify(sent2));
  assert.equal(sent2.data.status, 'COMPLETED'); assert.equal(io.tables.request_orders.length, 2);
  assert.equal(new Set(io.tables.request_orders.map(r => r.source_ref_id)).size, 2);
  assert.equal(new Set(io.tables.request_order_line_sources.map(r => r.request_allocation_draft_id)).size, 2);
  assert.equal(JSON.stringify(h.rows()[0]), old);
  assert.equal(execute(h, io, p2, pv2.data.confirm_with_checksum).data.status, 'ALREADY_COMPLETED');
  assert.equal(io.tables.request_orders.length, 2);
});

test('old payload key and unknown-outcome journal survive: preview cannot erase evidence, same-key retry reuses output', () => {
  const h = host(); h.ensure(); const io = sendIo(h, { responseLost: true }), p = { planning_cycle: cycle, tier_scope: 'ALL' };
  // Frozen from clean main f86d7d: old unknown-outcome journals must remain addressable.
  assert.equal(h.c.rosOrchestrationKey_(p), 'ROSEXEC-48141186997A5D6A');
  const pv = preview(h, io, p); assert.equal(pv.success, true);
  const sent = execute(h, io, p, pv.data.confirm_with_checksum); assert.equal(sent.success, false);
  assert.equal(io.tables.request_orders.length, 1); assert.equal(h.rows()[0].status, 'draft');
  const bytes = JSON.stringify(io.store);
  assert.equal(preview(h, io, p).errors[0].code, 'SEND_EXECUTION_RECONCILIATION_REQUIRED');
  assert.equal(JSON.stringify(io.store), bytes);
  const retry = execute(h, io, p, pv.data.confirm_with_checksum); assert.equal(retry.success, true, JSON.stringify(retry));
  assert.equal(io.tables.request_orders.length, 1); assert.equal(retry.data.status, 'COMPLETED');
});

test('real client recovers a schema-failed 66 journal through read-only status and same-key execute exactly once', async () => {
  const h = host(); h.ensure(); const io = sendIo(h), p = sendPayload(h), first = preview(h, io, p);
  const writer = io.createRequestOrderDraft;
  io.createRequestOrderDraft = () => ({ success: false, code: 'HEADER_ORDER_MISMATCH', error: 'PRODUCTION_SAFETY:HEADER_ORDER_MISMATCH [request_orders]', zero_write: true });
  assert.equal(execute(h, io, p, first.data.confirm_with_checksum).success, false);
  assert.equal(io.tables.request_orders.length, 0);
  io.createRequestOrderDraft = writer;
  const clientSource = read('assets/js/pages/request-order.js');
  const names = ['_roPrepareSendPlan_', '_roSendRunToCompletion_', '_roSendWrittenSoFar_'];
  const code = extract(clientSource.replace(/^async function /gm, 'function '), n => names.includes(n), () => false)
    .map(f => ['_roPrepareSendPlan_', '_roSendRunToCompletion_'].includes(f.name) ? 'async ' + f.text : f.text).join('\n');
  const modes = []; let reads = 0;
  const db = {
    sendRequestOrderOrchestration: async payload => {
      modes.push(payload.mode); io.resetClock();
      const r = h.c.handleRequestOrderSendOrchestrate_(payload, io);
      return r.success ? r : { ...r, error: r.errors[0] };
    },
    getRequestOrderSendStatus: async payload => {
      reads++; const before = JSON.stringify(io.store);
      const r = h.c.handleRequestOrderSendStatus_(payload, io);
      assert.equal(JSON.stringify(io.store), before, 'Status read must not repair/reset journal'); return r;
    }
  };
  const client = vm.createContext({ window: { KM: { DB: db } }, console }); vm.runInContext(code, client);
  const plan = await client._roPrepareSendPlan_(db, p);
  assert.equal(plan.success, true); assert.equal(plan.data.status, 'FAILED'); assert.equal(reads, 1);
  assert.equal(plan.data.orchestration_key, first.data.orchestration_key);
  assert.equal(plan.data.confirm_with_checksum, first.data.confirm_with_checksum);
  assert.deepEqual(modes, ['preview']); assert.equal(io.tables.request_orders.length, 0, 'Preparation never executes');
  const done = await client._roSendRunToCompletion_(p, plan.data.confirm_with_checksum, plan.data, 1);
  assert.equal(done.done, true, JSON.stringify(done)); assert.deepEqual(modes, ['preview', 'execute']);
  assert.equal(io.tables.request_orders.length, 1); assert.equal(io.calls(), 1);
  assert.equal(execute(h, io, p, first.data.confirm_with_checksum).data.status, 'ALREADY_COMPLETED');
  assert.equal(io.tables.request_orders.length, 1); assert.equal(io.calls(), 1);
});

test('preview checksum and identity guards reject source drift, absent successor identity and stale generation sets', () => {
  const h = host(); const initial = h.ensure(); h.submit(initial.data.request_allocation_draft_id);
  h.ensure({ creation_base_id: initial.data.request_allocation_draft_id });
  const io = sendIo(h);
  assert.equal(preview(h, io, { planning_cycle: cycle, tier_scope: 'ALL' }).errors[0].code, 'SEND_GENERATION_IDENTITY_REQUIRED');
  const p = sendPayload(h), pv = preview(h, io, p); assert.equal(pv.success, true);
  const changed = h.ensure({ creation_base_id: initial.data.request_allocation_draft_id, order_qty: 2100 }); assert.equal(changed.success, true);
  assert.equal(execute(h, io, p, pv.data.confirm_with_checksum).errors[0].code, 'SEND_WORKSET_DRIFT');
  assert.equal(execute(h, io, { ...p, allocation_draft_ids: ['stale'] }, pv.data.confirm_with_checksum).errors[0].code, 'SEND_GENERATION_MISMATCH');
  assert.equal(io.calls(), 0);
});

test('each continuation admits only one Series, skips proven output and completes once', () => {
  const h = host(); h.ensure();
  h.seed(h.draft({ request_allocation_draft_id: h.c.KMRDV2.draftId({ ...scope, sku: 'B' }, cycle), sku: 'B', series: 'BETA' }));
  h.seed(h.draft({ request_allocation_draft_id: h.c.KMRDV2.draftId({ ...scope, sku: 'C' }, cycle), sku: 'C', series: 'GAMMA' }));
  const io = sendIo(h, { writeMs: 20000 }), p = sendPayload(h), pv = preview(h, io, p);
  assert.equal(pv.success, true); let out;
  for (let n = 0; n < 3; n++) {
    out = execute(h, io, p, pv.data.confirm_with_checksum, { continuation: n });
    assert.equal(out.success, true, JSON.stringify(out)); assert.equal(io.calls(), n + 1);
    assert.equal(out.data.status, n < 2 ? 'PARTIAL_RESUMABLE' : 'COMPLETED');
    if (n < 2) assert.ok(h.rows().every(r => r.status === 'draft'));
  }
  assert.equal(out.data.verified_lines, 3); assert.equal(io.tables.request_orders.length, 3);
  assert.equal(execute(h, io, p, pv.data.confirm_with_checksum).data.status, 'ALREADY_COMPLETED');
  assert.equal(io.calls(), 3);
});

test('transition failure preserves source state and reuses the exact existing RO', () => {
  const h = host(); h.ensure(); const options = { transitionFails: true }, io = sendIo(h, options), p = sendPayload(h), pv = preview(h, io, p);
  assert.equal(execute(h, io, p, pv.data.confirm_with_checksum).errors[0].code, 'ALLOCATION_TRANSITION_FAILED');
  assert.equal(h.rows()[0].status, 'draft'); assert.equal(io.tables.request_orders.length, 1);
  options.transitionFails = false;
  const done = execute(h, io, p, pv.data.confirm_with_checksum); assert.equal(done.data.status, 'COMPLETED');
  assert.equal(io.tables.request_orders.length, 1);
});

test('public flat header compatibility route cannot mint a competing/arbitrary draft', () => {
  const h = host(), w = h.writes();
  assert.equal(h.c.handleUpsertRequestOrderAllocationDraft_({ ...scope, planning_cycle: cycle }).success, false);
  assert.equal(h.c.handleUpsertRequestOrderAllocationDraft_({ request_allocation_draft_id: 'invented' }).success, false);
  assert.equal(h.writes(), w);
});

const fixture = extract(read('assets/tests/order-mainline-phase1.cjs'), n => ['host', 'request', 'status'].includes(n),
  n => ['stockHeaders', 'movementHeaders'].includes(n)).map(x => x.text).join('\n');
const loadFactory = p => read(path.basename(p) === '13_procurement_handlers.gs' ? candidate + '13_procurement_handlers.gs' : p);
const canonicalFactory = new Function('assert', 'vm', 'read', 'gs', 'crypto', fixture + '\nreturn {host,request,status};')(
  assert, vm, loadFactory, active, crypto);
function factoryHost() {
  const h = canonicalFactory.host(); vm.runInContext(sources['68_request_generation_lifecycle.gs'], h.c);
  for (const sh of Object.values(h.tables)) {
    const real = sh.getRange; sh.getRange = (...args) => ({ ...real(...args), setNumberFormat() { return this; } });
  }
  return h;
}

test('actual 13_ 22-line create uses three write calls, exact totals, unique IDs and stable execution reuse', () => {
  const h = factoryHost(), lines = Array.from({ length: 22 }, (_, i) => ({ sku: 'SKU-' + i, company: 'KM',
    series: 'ALPHA', country: 'US', marketplace: 'Amazon', request_bucket: 'T1', request_month: '2027-01', requested_qty: 40,
    units_per_carton: 10, request_allocation_draft_id: 'RD::MONTHLY_ORDER::2026-12::company=KM|country=US|draft_purpose=regular|marketplace=Amazon|sku=SKU-' + i + '|request_generation=2' }));
  const body = { company: '', source: 'manual', source_ref_type: 'request_order_allocation_batch', planning_cycle: cycle,
    series: 'ALPHA', warehouse_id: 'FACTORY-A', lines };
  const before = h.writes(), created = h.c.handleCreateRequestOrderDraft_(body);
  assert.equal(created.success, true, JSON.stringify(created)); assert.equal(created.data.total_qty, 880);
  assert.equal(h.writes() - before, 3, 'one setValues per detail/source table and one header append');
  assert.equal(h.rows('request_order_lines').length, 22); assert.equal(h.rows('request_order_line_sources').length, 22);
  assert.equal(new Set(h.rows('request_order_lines').map(r => r.request_order_line_id)).size, 22);
  assert.equal(new Set(h.rows('request_order_line_sources').map(r => r.request_order_line_source_id)).size, 22);
  const w = h.writes(), retry = h.c.handleCreateRequestOrderDraft_(body);
  assert.equal(retry.success, true); assert.equal(retry.data.reused, true); assert.equal(h.writes(), w);
  assert.equal(retry.data.request_order_id, created.data.request_order_id);
  const successor = h.c.handleCreateRequestOrderDraft_({ ...body, lines: lines.map(l => ({ ...l,
    request_allocation_draft_id: l.request_allocation_draft_id.replace('request_generation=2', 'request_generation=3') })) });
  assert.equal(successor.success, true, JSON.stringify(successor)); assert.equal(successor.data.reused, false);
  assert.notEqual(successor.data.execution_key, created.data.execution_key); assert.equal(h.rows('request_orders').length, 2);
});

test('batched 13_ partial source write fails with original rollback; no orphan or replacement history', () => {
  const h = factoryHost(), existing = canonicalFactory.request(h), history = JSON.stringify(h.rows('request_orders'));
  let once = true;
  h.tables.request_order_line_sources.beforeWrite = () => { if (once) { once = false; throw Error('source batch failed'); } };
  const failed = h.c.handleCreateRequestOrderDraft_({ company: 'KM', warehouse_id: 'FACTORY-A',
    source_ref_type: 'request_order_allocation_batch', planning_cycle: cycle, series: 'ALPHA',
    lines: [{ sku: 'SKU-A', company: 'KM', requested_qty: 100, units_per_carton: 10, request_bucket: 'T1',
      request_month: '2027-01', request_allocation_draft_id: 'RD::MONTHLY_ORDER::2026-12::new' }] });
  assert.equal(failed.success, false); assert.equal(JSON.stringify(h.rows('request_orders')), history);
  assert.ok(h.rows('request_order_lines').every(r => r.request_order_id === existing));
  assert.ok(h.rows('request_order_line_sources').every(r => r.request_order_id === existing));
});

test('R9 pending factory switch and verified readback still work with candidate 13_', () => {
  const h = factoryHost(), id = canonicalFactory.request(h); canonicalFactory.status(h, id, 'submit');
  h.tables.warehouses.grid.push(['FACTORY-B', true, true, 'ResTW', 'Factory B', 'TW', 'FACTORY']);
  const body = { request_order_id: id, transition: 'set_factory', warehouse_id: 'FACTORY-B',
    expected_warehouse_id: 'FACTORY-A', expected_factory_id: 'FACTORY-A' };
  const r = h.c.handleUpdateRequestOrderStatus_(body); assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(r.data.verified, true); assert.equal(h.rows('request_orders')[0].factory_id, 'FACTORY-B');
  const w = h.writes(); assert.equal(h.c.handleUpdateRequestOrderStatus_(body).error, 'REQUEST_FACTORY_CONFLICT'); assert.equal(h.writes(), w);
});

test('batch lifecycle submit uses one read set, does not normalize/write native-Date submitted history', () => {
  const h = host(); h.ensure();
  const history = h.draft({ request_allocation_draft_id: 'RAD-HISTORY', status: 'submitted',
    t2_month: new Date('2027-01-31T16:00:00Z') }); h.seed(history);
  const bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid[2]);
  const id = h.rows()[0].request_allocation_draft_id, real = h.c.rprBuildSheetSet_;
  let loads = 0; h.c.rprBuildSheetSet_ = (...args) => { loads++; return real(...args); };
  const r = h.c.handleSubmitRequestOrderAllocationDrafts_({ draft_ids: [id, id, 'RAD-HISTORY'] });
  assert.equal(r.success, true, JSON.stringify(r)); assert.equal(r.data.submitted, 1); assert.equal(loads, 1);
  assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid[2]), bytes);
  assert.equal(h.rows()[0].status, 'submitted');
});

test('cancelled/ambiguous batch submission fails all-or-nothing before physical writes', () => {
  const h = host(); h.ensure(); const id = h.rows()[0].request_allocation_draft_id;
  h.seed(h.draft({ request_allocation_draft_id: 'CANCELLED', sku: 'other', status: 'cancelled' }));
  const bytes = JSON.stringify(h.rows()), w = h.writes();
  const r = h.c.handleSubmitRequestOrderAllocationDrafts_({ draft_ids: [id, 'CANCELLED'] });
  assert.equal(r.success, false); assert.equal(h.writes(), w); assert.equal(JSON.stringify(h.rows()), bytes);
});

test('unreadable legacy journal is not treated as no outcome and cannot be overwritten', () => {
  const h = host(); h.ensure(); const io = sendIo(h), p = { planning_cycle: cycle, tier_scope: 'ALL' }, key = h.c.rosOrchestrationKey_(p);
  io.store[h.c.ROS_JOURNAL_PREFIX_ + key] = JSON.stringify({ chunks: 2, len: 100 });
  const bytes = JSON.stringify(io.store);
  assert.equal(preview(h, io, p).errors[0].code, 'SEND_JOURNAL_UNREADABLE');
  assert.equal(JSON.stringify(io.store), bytes); assert.equal(io.calls(), 0);
});

test('positive unsupported/blank T2/T3 month blocks the entire Send before canonical create; zero/terminal tiers exempt', () => {
  for (const month of ['', '2027-13', '02/2027', '2027-02-01']) {
    const h = host(); h.seed(h.draft({ t2_month: month, t3_month: '', t3_order_qty: 400 }));
    const io = sendIo(h), p = sendPayload(h), before = JSON.stringify(h.rows());
    const r = preview(h, io, p);
    assert.equal(r.success, false); assert.equal(r.errors[0].code, 'INVALID_REQUEST_MONTH', JSON.stringify(r));
    assert.equal(io.calls(), 0); assert.equal(JSON.stringify(h.rows()), before);
  }
  const h = host(); h.seed(h.draft({ t1_month: '', t1_order_qty: 0, t3_month: '', t3_order_qty: 40, t3_status: 'submitted' }));
  const io = sendIo(h); assert.equal(preview(h, io, sendPayload(h)).success, true);
});

test('canonical 13_ independently refuses invalid month zero-write but still replays pre-existing old execution', () => {
  const h = factoryHost(), body = { source_ref_type: 'request_order_allocation_batch', company: '', series: 'ALPHA', planning_cycle: cycle,
    warehouse_id: 'FACTORY-A', lines: [{ sku: 'SKU-A', company: 'KM', requested_qty: 40, units_per_carton: 10,
      request_bucket: 'T2', request_month: '', request_allocation_draft_id: 'OLD-DRAFT' }] };
  const before = h.writes(); assert.equal(h.c.handleCreateRequestOrderDraft_(body).error, 'INVALID_REQUEST_MONTH'); assert.equal(h.writes(), before);
  const id = canonicalFactory.request(h), key = h.c.roExecutionKey_('', cycle, 'ALPHA', ['OLD-DRAFT']);
  h.put('request_orders', 'request_order_id', id, 'source_ref_type', 'request_order_allocation_batch');
  h.put('request_orders', 'request_order_id', id, 'source_ref_id', key);
  const w = h.writes(), replay = h.c.handleCreateRequestOrderDraft_(body);
  assert.equal(replay.success, true); assert.equal(replay.data.reused, true); assert.equal(h.writes(), w);
});

test('66 default IO normalizes native Date months for workset and output verification without historical writes', () => {
  const h = host(); h.seed(h.draft({ t2_month: new Date('2027-01-31T16:00:00Z') }));
  const bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid), io = h.c.rosDefaultIo_();
  const rows = io.readTable(h.ss, 'request_order_allocation_drafts');
  assert.equal(rows[0].t2_month, '2027-02');
  const ws = h.c.rosBuildWorkset_(rows, { planning_cycle: cycle, tier_scope: 'ALL', series_by_sku: {}, units_per_carton_by_sku: {} });
  assert.equal(ws.blocking_conflicts.length, 0); assert.equal(ws.rows[0].request_month, '2027-02');
  assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid), bytes); assert.equal(h.writes(), 0);
});

test('full actual bundle -> ensure -> 66 -> canonical 13_ -> batched submit -> replay with Sheets month coercion', () => {
  const h = host(); h.c.procurementToday_ = () => '2026-12-08';
  const wh = h.sheet('warehouses', ['warehouse_id', 'is_factory_warehouse', 'is_active', 'company', 'warehouse_name', 'country', 'warehouse_type']);
  wh.grid.push(['WH-TW-CN-FACTORY-YOUXIN', true, true, 'ResTW', 'Factory', 'TW', 'FACTORY']);
  const skus = h.sheet('sku_details', ['sku', 'series', 'units_per_carton', 'lifecycle']);
  skus.grid.push([scope.sku, 'CO1100', 10, 'active']);
  const first = h.ensure(); assert.equal(first.success, true, JSON.stringify(first));
  const io = sendIo(h), defaultIo = h.c.rosDefaultIo_();
  io.readTable = defaultIo.readTable;
  let calls = 0; io.createRequestOrderDraft = b => { calls++; return h.c.handleCreateRequestOrderDraft_(b); };
  const p = sendPayload(h), pv = preview(h, io, p); assert.equal(pv.success, true, JSON.stringify(pv));
  const out = execute(h, io, p, pv.data.confirm_with_checksum); assert.equal(out.success, true, JSON.stringify(out));
  assert.equal(out.data.status, 'COMPLETED'); assert.equal(out.data.verified_units, 2000);
  assert.equal(h.rows('request_order_lines')[0].request_month, '2027-02');
  assert.equal(h.rows('request_order_line_sources')[0].source_month, '2027-02');
  assert.equal(h.rows()[0].status, 'submitted');
  const history = JSON.stringify(h.rows()[0]);
  assert.equal(h.ensure({ creation_base_id: first.data.request_allocation_draft_id }).success, true);
  const p2 = sendPayload(h), pv2 = preview(h, io, p2); assert.equal(pv2.success, true, JSON.stringify(pv2));
  assert.equal(execute(h, io, p2, pv2.data.confirm_with_checksum).data.status, 'COMPLETED');
  assert.equal(h.rows('request_orders').length, 2); assert.equal(h.rows('request_order_lines').length, 2);
  assert.equal(new Set(h.rows('request_order_line_sources').map(r => r.request_allocation_draft_id)).size, 2);
  const w = h.writes(); assert.equal(execute(h, io, p, pv.data.confirm_with_checksum).data.status, 'ALREADY_COMPLETED');
  assert.equal(h.writes(), w); assert.equal(calls, 2); assert.equal(JSON.stringify(h.rows()[0]), history);
});

function globalFunctions(source) {
  const c = vm.createContext({}); vm.runInContext(source, c);
  return Object.fromEntries(Object.entries(c).filter(([, value]) => typeof value === 'function').map(([name, value]) => [name, value.toString().replace(/\r\n/g, '\n')]));
}

test('native ongoing-supply admission still withholds untouched AI suggestions without bypassing guards', () => {
  const h = host(); h.seed(h.draft({ t2_recommended_qty: 2000, t2_user_edited: false }));
  const io = sendIo(h); io.ongoingAdmission = () => ({ ok: false, code: 'ONGOING_CHECK_FAILED', byKey: {} });
  const r = preview(h, io, sendPayload(h));
  assert.equal(r.success, false); assert.equal(r.errors[0].code, 'ONGOING_SUPPLY_NOT_CONFIRMED'); assert.equal(io.calls(), 0);
});

test('multi-scope readback physically reads each table and readiness once; snapshots/readiness equal single-scope results', () => {
  const h = host(); h.ensure();
  const other = { company: 'KM', country: 'US', marketplace: 'Shopify', sku: 'GA0450-R', draft_purpose: 'regular' };
  h.seed(h.draft({ ...other, request_allocation_draft_id: h.c.KMRDV2.draftId(other, cycle), t2_month: new Date('2027-01-31T16:00:00Z') }));
  h.c.OP_GAP_TABLE_ = 'order_planning_gap';
  const skuTable = h.sheet('sku_details', ['sku', 'units_per_carton']);
  skuTable.grid.push([scope.sku, 10], [other.sku, 10]);
  h.sheet('order_planning_gap', ['company', 'country', 'marketplace', 'sku', 'row_status']);
  h.c.gapReadObjects_ = (_, name) => {
    const sh = h.sheets[name]; if (!sh) return [];
    const data = sh.getDataRange().getValues(); return data.slice(1).map(row => Object.fromEntries(data[0].map((key, i) => [key, row[i]])));
  };
  let readinessReads = 0;
  h.c.recGenReadGapReadiness_ = () => { readinessReads++; return { contract: 'GAP_READINESS_V1', state: 'NONE', status: 'NONE', ready: true }; };
  const scopes = [scope, other].map(({ company, country, marketplace }) => ({ company, country, marketplace }));
  const expected = scopes.map(sc => h.c.recGenFlatReadback_(h.ss, sc, '', cycle).data);
  assert.ok(expected.every(r => r.gap_readiness && r.drafts.every(d => d.recommendedSnapshot)));
  const counts = {};
  for (const [name, sh] of Object.entries(h.sheets)) {
    const real = sh.getDataRange; sh.getDataRange = () => { counts[name] = (counts[name] || 0) + 1; return real(); };
  }
  readinessReads = 0; const w = h.writes();
  const multi = h.c.handleGetActiveRequestOrderDraftReadback_({ scopes, planningCycle: cycle });
  assert.equal(multi.success, true, JSON.stringify(multi)); assert.equal(multi.data.scopeCount, 2);
  assert.equal(counts.request_order_allocation_drafts, 1); assert.equal(counts.order_planning_gap, 1); assert.equal(counts.sku_details, 1);
  assert.equal(readinessReads, 1); assert.equal(h.writes(), w);
  const byScope = Object.fromEntries(expected.map(r => [[r.scope.company, r.scope.country, r.scope.marketplace].join('|'), r]));
  for (const r of multi.data.results) assert.deepEqual(JSON.parse(JSON.stringify(r)), JSON.parse(JSON.stringify(byScope[[r.scope.company, r.scope.country, r.scope.marketplace].join('|')])));
});

const legacyAugust = 'Sat Aug 01 2026 00:00:00 GMT+0800 (Taiwan Standard Time)';
const legacySeptember = 'Tue Sep 01 2026 00:00:00 GMT+0800 (\u53f0\u5317\u6a19\u6e96\u6642\u9593)';

test('frozen pre-fix normalization reproduces the installed failure; bounded read fix leaves all rows untouched', () => {
  const failingSource = read('assets/tests/fixtures/po-main-backend-pre-bounded-month.gs.txt');
  for (const oldMonth of [legacyAugust, legacySeptember, 'N/A', ' ', 46419]) {
    const h = host();
    h.seed(h.draft({ company: 'KM', country: 'US', marketplace: 'Shopify' }));
    h.seed(h.draft({ request_allocation_draft_id: 'RAD-OLD', company: 'Other', country: 'DE', marketplace: 'Legacy',
      planning_cycle: '2026-08', status: 'submitted', t1_month: oldMonth }));
    const bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid);
    vm.runInContext(failingSource, h.c, { filename: 'frozen-pre-bounded-month-normalization.gs.txt' });
    const request = { planningCycle: cycle, scope: { company: 'KM', country: 'US', marketplace: 'Shopify' } };
    const old = h.c.handleGetActiveRequestOrderDraftReadback_(request);
    assert.equal(old.error, 'READBACK_ERROR'); assert.match(old.message, /INVALID_REQUEST_MONTH:PLANNING_CYCLE_/);
    vm.runInContext(sources['68_request_generation_lifecycle.gs'], h.c);
    const fixed = h.c.handleGetActiveRequestOrderDraftReadback_(request);
    assert.equal(fixed.success, true, JSON.stringify(fixed)); assert.equal(fixed.data.drafts.length, 1);
    assert.equal(fixed.data.drafts[0].tiers[1].month, '2027-02');
    assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid), bytes); assert.equal(h.writes(), 0);
  }
});

test('explicit numeric-GMT transports normalize in project timezone, independent of parenthesized label', () => {
  const h = host();
  assert.equal(h.c.ra10Month_(legacyAugust, h.ss), '2026-08');
  assert.equal(h.c.ra10Month_(legacySeptember, h.ss), '2026-09');
  assert.equal(h.c.ra10Month_('Fri Jul 31 2026 23:30:00 GMT-0200 (label ignored)', h.ss), '2026-08');
  assert.equal(h.c.ra10Month_('Sat Aug 01 2026 00:00:00 GMT+1400', h.ss), '2026-07');
  h.c.Utilities.formatDate = (date, tz, format) => { assert.equal(tz, 'UTC'); assert.equal(format, 'yyyy-MM'); return date.toISOString().slice(0, 7); };
  assert.equal(h.c.ra10Month_(legacyAugust, { getSpreadsheetTimeZone: () => 'UTC' }), '2026-07');
});

test('unknown/ambiguous date values retain raw read transport and remain strict failures for writes', () => {
  const h = host();
  for (const value of ['N/A', ' ', 46419, '08/01/2026', '2026-08-01 00:00:00',
    'Sun Feb 29 2026 00:00:00 GMT+0800 (invalid calendar)',
    'Sun Aug 01 2026 00:00:00 GMT+0800 (incorrect weekday)',
    'Sat Aug 01 2026 00:00:00 GMT+1460 (invalid offset)',
    'Sat Aug 01 2026 00:00:00 GMT+1401 (invalid offset)']) {
    assert.equal(h.c.ra10ReadMonth_(value, h.ss), value);
    assert.throws(() => h.c.ra10Month_(value, h.ss), /INVALID_REQUEST_MONTH/);
  }
});

test('bounded query skips unrelated tiers and old cycles, while selected positive invalid month still blocks Send zero-write', () => {
  const h = host(); h.seed(h.draft());
  h.seed(h.draft({ request_allocation_draft_id: 'OLD-SAME-SCOPE', planning_cycle: '2026-08', status: 'submitted', t2_month: 'N/A' }));
  h.seed(h.draft({ request_allocation_draft_id: 'OTHER-SCOPE', company: 'Other', status: 'draft', t2_month: 'unknown' }));
  let normalizations = 0; const real = h.c.ra10ReadMonth_;
  h.c.ra10ReadMonth_ = (...args) => { normalizations++; return real(...args); };
  const active = h.c.rpoFlatLoadActive_(h.ss, { planningCycle: cycle, businessScope: scope });
  assert.equal(active.status, 'REUSE'); assert.equal(normalizations, 5, 'current four cells plus old cycle only; unrelated scope untouched');
  const id = active.draftId, before = h.writes();
  assert.equal(h.c.rpoFlatLoadById_(h.ss, id).status, 'FOUND');
  assert.equal(h.ensure({ order_qty: 2100 }).success, true);
  assert.equal(h.rows()[1].t2_month, 'N/A'); assert.ok(h.writes() > before);
  const selected = h.sheets.request_order_allocation_drafts, col = selected.grid[0].indexOf('t2_month'); selected.grid[1][col] = 'N/A';
  const io = sendIo(h); io.readTable = h.c.rosDefaultIo_().readTable;
  h.sheet('sku_details', ['sku', 'units_per_carton', 'series']).grid.push([scope.sku, 10, 'CO1100']);
  const bytes = JSON.stringify(selected.grid), w = h.writes(), pv = preview(h, io, sendPayload(h));
  assert.equal(pv.success, false); assert.equal(pv.errors[0].code, 'INVALID_REQUEST_MONTH');
  assert.equal(io.calls(), 0); assert.equal(h.writes(), w); assert.equal(JSON.stringify(selected.grid), bytes);
});

test('scoped view and Send normalize the known GMT strings without rewriting old submitted rows', () => {
  const h = host(); h.seed(h.draft({ t2_month: legacySeptember }));
  h.seed(h.draft({ request_allocation_draft_id: 'OLD', planning_cycle: '2026-08', status: 'submitted', t2_month: legacyAugust }));
  const bytes = JSON.stringify(h.sheets.request_order_allocation_drafts.grid);
  assert.equal(h.c.recGenFlatReadback_(h.ss, scope, scope.sku, cycle).data.draft.tiers[1].month, '2026-09');
  const rows = h.c.rosDefaultIo_().readTable(h.ss, 'request_order_allocation_drafts');
  const ws = h.c.rosBuildWorkset_(rows, { planning_cycle: cycle, tier_scope: 'ALL', series_by_sku: {}, units_per_carton_by_sku: {} });
  assert.equal(ws.blocking_conflicts.length, 0); assert.equal(ws.rows[0].request_month, '2026-09');
  assert.equal(JSON.stringify(h.sheets.request_order_allocation_drafts.grid), bytes); assert.equal(h.writes(), 0);
});
