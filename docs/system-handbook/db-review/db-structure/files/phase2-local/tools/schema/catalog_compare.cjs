#!/usr/bin/env node
'use strict';
/*
 * catalog_compare.cjs  (round h, lane F, 2026-12-19)
 * Compares the REAL catalog of a disposable synthetic PostgreSQL (dumped by catalog_query.sql + catalog_indexes.sql) with the STATIC
 * coverage model (schema_coverage.cjs outputs: COVERAGE-SCHEMA-COLUMNS.csv, KEYS-CONSTRAINTS.csv, COVERAGE-SOURCE-COLUMNS.csv,
 * COVERAGE-SUMMARY.json). Pure module (no database, no network). It is NOT data acceptance: it compares structure only.
 *
 * What is compared
 *   tables / views : every static object that is live (not dropped) must exist in the catalog; every catalog object (outside the
 *                    system schemas) must exist in the static model.
 *   columns        : presence both ways; for tables also the normalized TYPE and NOT NULL flag (static parse vs information_schema).
 *   constraints    : PRIMARY KEY, UNIQUE, FOREIGN KEY (referenced table + columns), CHECK (count per table), unique indexes (by name).
 *   RLS / policies : static says 0 statements / 0 policies; catalog must agree.
 *   migrations     : the migration files the static parser read == the files the suite applied.
 *   source map     : the 2,306 source columns re-classified from the CATALOG (core target present? staging view column present?) must
 *                    equal the static classification (463 core + 1,843 staging) row by row.
 * Every difference is either UNEXPLAINED (fails the suite) or EXPLAINED with a reason from the explicit rule list in EXPLAINERS.
 * An explained difference is still printed and counted; the rule list is data, not a silent skip.
 */
const fs = require('node:fs');
const path = require('node:path');

// ---- tiny CSV reader (RFC 4180 subset, header row) ------------------------------------------------------------------------
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') { q = true; continue; }
    if (c === ',') { row.push(cur); cur = ''; continue; }
    if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; continue; }
    if (c === '\r') continue;
    cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length > 1 || (r[0] || '') !== '').map((r) => { const o = {}; head.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i]; }); return o; });
}

// ---- type normalisation: static CREATE TABLE text -> information_schema.columns.data_type -----------------------------------
const TYPE_ALIAS = {
  int: 'integer', int4: 'integer', integer: 'integer', serial: 'integer', serial4: 'integer',
  int8: 'bigint', bigint: 'bigint', bigserial: 'bigint', serial8: 'bigint',
  int2: 'smallint', smallint: 'smallint', smallserial: 'smallint',
  bool: 'boolean', boolean: 'boolean',
  text: 'text', varchar: 'character varying', 'character varying': 'character varying', char: 'character', character: 'character', bpchar: 'character',
  timestamptz: 'timestamp with time zone', 'timestamp with time zone': 'timestamp with time zone',
  timestamp: 'timestamp without time zone', 'timestamp without time zone': 'timestamp without time zone',
  timetz: 'time with time zone', time: 'time without time zone', date: 'date', interval: 'interval',
  numeric: 'numeric', decimal: 'numeric', float8: 'double precision', 'double precision': 'double precision', float4: 'real', real: 'real',
  jsonb: 'jsonb', json: 'json', uuid: 'uuid', bytea: 'bytea', inet: 'inet', cidr: 'cidr', xml: 'xml', oid: 'oid', name: 'name'
};
function normStaticType(t) {
  let s = String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (/\[\]\s*$/.test(s) || /^array\b/.test(s)) return 'ARRAY';
  s = s.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^pg_catalog\./, '');
  return TYPE_ALIAS[s] || ('USER-DEFINED?' + s);
}
const isSerial = (t) => /^(small|big)?serial[248]?\b/i.test(String(t || '').trim());

// ---- constraint normalisation ---------------------------------------------------------------------------------------------
const stripPublic = (s) => String(s || '').replace(/\bpublic\./g, '');
const normCols = (s) => String(s || '').split(/[\s,]+/).map((x) => x.replace(/^"|"$/g, '')).filter(Boolean).join(',');
function parseCatalogConstraint(k) {
  const def = String(k.def || '');
  const o = { schema: k.schema, table: `${k.schema}.${k.table}`, name: k.name, kind: null, columns: '', ref_table: '', ref_columns: '' };
  let m;
  if ((m = /^PRIMARY KEY \(([^)]*)\)/.exec(def))) { o.kind = 'PRIMARY KEY'; o.columns = normCols(m[1]); }
  else if ((m = /^UNIQUE (?:NULLS NOT DISTINCT )?\(([^)]*)\)/.exec(def))) { o.kind = 'UNIQUE'; o.columns = normCols(m[1]); }
  else if ((m = /^FOREIGN KEY \(([^)]*)\) REFERENCES ([^\s(]+)\(([^)]*)\)/.exec(def))) {
    o.kind = 'FOREIGN KEY'; o.columns = normCols(m[1]);
    const rt = stripPublic(m[2]).replace(/"/g, ''); o.ref_table = rt.includes('.') ? rt : 'public.' + rt; o.ref_columns = normCols(m[3]);
  } else if (/^CHECK \(/.test(def)) o.kind = 'CHECK';
  else if (/^EXCLUDE\b/.test(def)) o.kind = 'EXCLUDE';
  else o.kind = 'OTHER:' + def.slice(0, 40);
  if (k.type === 't') o.kind = 'CONSTRAINT TRIGGER';
  return o;
}

// ---- the explicit explainer rules (data, printed in the report) -----------------------------------------------------------
// Each rule: { id, cls, test(diff, ctx) -> bool, reason }. A diff with no matching rule is UNEXPLAINED.
const EXPLAINERS = [
  { id: 'X-VIEW-UNRESOLVED', cls: ['column_catalog_only'],
    test: (d, ctx) => ctx.partialViews.has(d.object),
    reason: 'the static parser cannot resolve this view\'s SELECT list (WITH / expression without alias / star): the catalog is authoritative for its columns' },
  { id: 'X-LIKE-TABLE', cls: ['column_catalog_only'],
    test: (d, ctx) => ctx.likeTables.has(d.object),
    reason: 'table is created with LIKE (static parser records the warning, columns unresolved)' }
];

function readStatic(dir) {
  const rd = (n) => fs.readFileSync(path.join(dir, n), 'utf8').replace(/^﻿/, '');
  return {
    schemaCols: parseCsv(rd('COVERAGE-SCHEMA-COLUMNS.csv')),
    sourceCols: parseCsv(rd('COVERAGE-SOURCE-COLUMNS.csv')),
    constraints: parseCsv(rd('KEYS-CONSTRAINTS.csv')),
    summary: JSON.parse(rd('COVERAGE-SUMMARY.json')),
    triggers: parseCsv(rd('TRIGGERS.csv')),
    functions: parseCsv(rd('FUNCTIONS.csv'))
  };
}

/**
 * @param {{staticDir:string, catalog:object, indexes:Array, appliedFiles:string[]}} inp
 *   catalog = parsed catalog_query.sql output; indexes = rows of catalog_indexes.sql ({schema,table,name,unique,def});
 *   appliedFiles = base names (no .up.sql) of the migration files the suite applied.
 */
function compare(inp) {
  const S = readStatic(inp.staticDir);
  const cat = inp.catalog;
  const diffs = []; const add = (cls, object, detail) => diffs.push({ cls, object, detail, explained: false, rule: '', reason: '' });
  const checks = []; const chk = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || '' });

  // ---- indexes of the catalog -------------------------------------------------------------------------------------------
  const idx = inp.indexes || [];

  // ---- migrations --------------------------------------------------------------------------------------------------------
  const staticMigs = (S.summary.migrations || []).map((m) => m.migration.replace(/\.up\.sql$/, '')).sort();
  const applied = (inp.appliedFiles || []).slice().sort();
  const onlyStatic = staticMigs.filter((x) => !applied.includes(x)), onlyApplied = applied.filter((x) => !staticMigs.includes(x));
  chk('static parser read exactly the migration files the suite applied', !onlyStatic.length && !onlyApplied.length && staticMigs.length > 0,
    `static ${staticMigs.length} applied ${applied.length}` + (onlyStatic.length ? ' only-static=' + onlyStatic.join(',') : '') + (onlyApplied.length ? ' only-applied=' + onlyApplied.join(',') : ''));
  if (onlyStatic.length || onlyApplied.length) add('migration_set', 'migrations', `static-only [${onlyStatic}] applied-only [${onlyApplied}]`);

  // ---- columns ------------------------------------------------------------------------------------------------------------
  const catCols = new Map(); // "schema.table.col" -> {type,nullable}
  const catObjs = new Map(); // "schema.table" -> set of cols
  for (const c of cat.columns || []) {
    catCols.set(`${c.schema}.${c.table}.${c.column}`, c);
    const k = `${c.schema}.${c.table}`; if (!catObjs.has(k)) catObjs.set(k, new Set()); catObjs.get(k).add(c.column);
  }
  const live = S.schemaCols.filter((r) => !r.dropped_in);
  const staticObjs = new Map(); // object -> {kind, cols:Set}
  for (const r of live) { if (!staticObjs.has(r.object)) staticObjs.set(r.object, { kind: r.kind, cols: new Set() }); staticObjs.get(r.object).cols.add(r.column); }
  const partialViews = new Set(); const likeTables = new Set();
  for (const r of live) if (r.kind !== 'table' && /^<.*>$/.test(r.column)) partialViews.add(r.object);
  for (const w of S.summary.warnings || []) { const m = /: (\S+) uses LIKE/.exec(w); if (m) likeTables.add(m[1]); }
  const ctx = { partialViews, likeTables };

  // objects
  const droppedObjs = new Set(S.schemaCols.filter((r) => r.dropped_in).map((r) => r.object));
  for (const [o, v] of staticObjs) {
    if (v.kind === 'matview') continue; // information_schema.columns does not list materialized views
    if (!catObjs.has(o)) add('object_static_only', o, `${v.kind} in static model but not in the catalog`);
  }
  for (const k of catObjs.keys()) if (!staticObjs.has(k)) add('object_catalog_only', k, 'object in the catalog but not in the static model');
  for (const o of droppedObjs) if (catObjs.has(o) && !staticObjs.has(o)) add('object_dropped_still_present', o, 'static says dropped, catalog still has it');

  let typeCompared = 0, typeOk = 0, nullCompared = 0, nullOk = 0, colMatched = 0;
  for (const r of live) {
    if (/^<.*>$/.test(r.column)) continue;
    const key = `${r.object}.${r.column}`; const c = catCols.get(key);
    const [sch, ...rest] = r.object.split('.'); const objName = rest.join('.');
    if (!c) { if (r.kind === 'matview') continue; add('column_static_only', key, `static ${r.kind} column (type ${r.type}) not in the catalog`); continue; }
    colMatched++;
    if (r.kind === 'table') {
      typeCompared++;
      const want = normStaticType(r.type), got = c.type;
      if (want === got) typeOk++; else add('type_mismatch', key, `static type "${r.type}" -> ${want}; catalog data_type "${got}"`);
      nullCompared++;
      const wantNotNull = r.not_null === 'Y' || isSerial(r.type); const gotNotNull = c.nullable === 'NO';
      if (wantNotNull === gotNotNull) nullOk++; else add('nullability_mismatch', key, `static not_null=${wantNotNull}; catalog is_nullable=${c.nullable}`);
    }
  }
  for (const [k, c] of catCols) {
    const obj = `${c.schema}.${c.table}`; const s = staticObjs.get(obj); if (!s) continue; // object-level diff already reported
    if (!s.cols.has(c.column)) add('column_catalog_only', obj, `${obj}.${c.column} (${c.type}) is in the catalog but not in the static model`);
  }

  // ---- constraints ---------------------------------------------------------------------------------------------------------
  const cc = (cat.constraints || []).map(parseCatalogConstraint).filter((o) => o.table);
  const sKeys = S.constraints.filter((k) => !k.dropped_in && k.kind !== 'DROP');
  const kcount = { PK: 0, UQ: 0, FK: 0, CHECK: 0, UIDX: 0 };
  const sig = (k) => `${k.table}|${k.kind}|${k.columns}|${k.ref_table}|${k.ref_columns}`;
  // PK / UNIQUE / FK
  for (const kind of ['PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY']) {
    const stat = sKeys.filter((k) => k.kind === kind).map((k) => ({ table: k.table, kind, columns: normCols(k.columns), ref_table: kind === 'FOREIGN KEY' ? stripPublic(k.ref_table).replace(/^/, '').replace(/^([^.]+)$/, 'public.$1') : '', ref_columns: normCols(k.ref_columns), name: k.name, migration: k.migration }));
    const real = cc.filter((o) => o.kind === kind);
    const used = new Set();
    for (const s of stat) {
      const hit = real.findIndex((r, i) => !used.has(i) && r.table === s.table && r.columns === s.columns && (kind !== 'FOREIGN KEY' || (stripPublic(r.ref_table) === stripPublic(s.ref_table) && (!s.ref_columns || r.ref_columns === s.ref_columns))));
      if (hit >= 0) used.add(hit); else add('constraint_static_only', `${s.table}`, `${kind} (${s.columns})${kind === 'FOREIGN KEY' ? ' -> ' + s.ref_table + '(' + s.ref_columns + ')' : ''} from ${s.migration} not in the catalog`);
    }
    real.forEach((r, i) => { if (!used.has(i) && staticObjs.has(r.table)) add('constraint_catalog_only', r.table, `${kind} (${r.columns})${kind === 'FOREIGN KEY' ? ' -> ' + r.ref_table + '(' + r.ref_columns + ')' : ''} named ${r.name} in the catalog but not in the static model`); });
    kcount[kind === 'PRIMARY KEY' ? 'PK' : kind === 'UNIQUE' ? 'UQ' : 'FK'] = real.length;
  }
  // CHECK counts per table
  const sCheck = new Map(), cCheck = new Map();
  for (const k of sKeys) if (k.kind === 'CHECK') sCheck.set(k.table, (sCheck.get(k.table) || 0) + 1);
  for (const o of cc) if (o.kind === 'CHECK') cCheck.set(o.table, (cCheck.get(o.table) || 0) + 1);
  for (const t of new Set([...sCheck.keys(), ...cCheck.keys()])) if ((sCheck.get(t) || 0) !== (cCheck.get(t) || 0)) add('check_count_mismatch', t, `static CHECK count ${sCheck.get(t) || 0}; catalog ${cCheck.get(t) || 0}`);
  kcount.CHECK = [...cCheck.values()].reduce((a, b) => a + b, 0);
  // other constraint kinds present in the catalog
  const otherKinds = cc.filter((o) => !['PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY', 'CHECK', 'CONSTRAINT TRIGGER'].includes(o.kind)); // constraint triggers are compared with the triggers below
  for (const o of otherKinds) add('constraint_other_kind', o.table, `${o.kind} ${o.name} (not modelled statically)`);
  // unique indexes (named)
  const idxBy = new Map(idx.map((i) => [`${i.schema}.${i.table}|${i.name}`, i]));
  for (const k of sKeys.filter((k) => /^UNIQUE INDEX/.test(k.kind))) {
    const hit = idxBy.get(`${k.table}|${k.name}`);
    if (!hit) add('index_static_only', k.table, `${k.kind} ${k.name} not in the catalog`);
    else if (!hit.unique) add('index_not_unique', k.table, `index ${k.name} is not UNIQUE in the catalog`);
    else kcount.UIDX++;
  }
  // every catalog unique index that is not backing a catalog constraint should be a modelled UNIQUE INDEX
  const constraintNames = new Set(cc.map((o) => `${o.table}|${o.name}`));
  const staticUidx = new Set(sKeys.filter((k) => /^UNIQUE INDEX/.test(k.kind)).map((k) => `${k.table}|${k.name}`));
  for (const i of idx) if (i.unique && !constraintNames.has(`${i.schema}.${i.table}|${i.name}`) && !staticUidx.has(`${i.schema}.${i.table}|${i.name}`) && staticObjs.has(`${i.schema}.${i.table}`)) add('index_catalog_only', `${i.schema}.${i.table}`, `unique index ${i.name} in the catalog but not in the static model`);

  // ---- triggers + functions (statement-level CREATE in the static model) -----------------------------------------------------
  const objs = inp.objects || { triggers: [], functions: [] };
  const sTrig = new Map();
  for (const t of S.triggers) { const k = t.table + '|' + t.name; if (t.action === 'DROP') sTrig.delete(k); else sTrig.set(k, t); }
  const cTrig = new Map(objs.triggers.map((t) => [`${t.schema}.${t.table}|${t.name}`, t]));
  let trigMatched = 0;
  for (const [k, t] of sTrig) {
    if (!staticObjs.has(t.table)) continue; // table dropped later
    const c = cTrig.get(k);
    if (!c) add('trigger_static_only', t.table, `trigger ${t.name} from ${t.migration} not in the catalog`);
    else { trigMatched++; if ((t.constraint_trigger === 'Y') !== !!c.constraint_trigger) add('trigger_kind_mismatch', t.table, `trigger ${t.name}: static constraint_trigger=${t.constraint_trigger}; catalog ${c.constraint_trigger}`); }
  }
  for (const [k, c] of cTrig) if (!sTrig.has(k) && staticObjs.has(`${c.schema}.${c.table}`)) add('trigger_catalog_only', `${c.schema}.${c.table}`, `trigger ${c.name} in the catalog but not in the static model`);
  const conTrigCat = cc.filter((o) => o.kind === 'CONSTRAINT TRIGGER').length, conTrigCatalogTrg = objs.triggers.filter((t) => t.constraint_trigger).length;
  chk('constraint triggers: pg_constraint (contype t) count == pg_trigger constraint triggers', conTrigCat === conTrigCatalogTrg, `pg_constraint ${conTrigCat}, pg_trigger ${conTrigCatalogTrg}`);
  const sFn = new Set(S.functions.filter((x) => !/ \(sequence\)$/.test(x.name)).map((x) => x.name));
  const cFn = new Set(objs.functions.map((x) => `${x.schema}.${x.name}`));
  for (const n of sFn) if (!cFn.has(n)) add('function_static_only', n, 'CREATE FUNCTION in the static model but no such function in the catalog');
  for (const n of cFn) if (!sFn.has(n)) add('function_catalog_only', n, 'function in the catalog but no CREATE FUNCTION statement in the static model');

  // ---- RLS / policies -----------------------------------------------------------------------------------------------------
  const rlsOn = (cat.rls || []).filter((r) => r.rls || r.force);
  chk('RLS: catalog tables with row security == static statements (static 0 is the model)', rlsOn.length === (S.summary.schema.rls_statements || 0), `static ${S.summary.schema.rls_statements}, catalog ${rlsOn.length}`);
  if (rlsOn.length !== (S.summary.schema.rls_statements || 0)) add('rls_mismatch', 'rls', `static ${S.summary.schema.rls_statements} statement(s); catalog ${rlsOn.length} table(s) with row security`);
  chk('policies: catalog == static', (cat.policies || []).length === (S.summary.schema.policies || 0), `static ${S.summary.schema.policies}, catalog ${(cat.policies || []).length}`);
  if ((cat.policies || []).length !== (S.summary.schema.policies || 0)) add('policy_mismatch', 'policies', `static ${S.summary.schema.policies}; catalog ${(cat.policies || []).length}`);

  // ---- 2,306 source columns re-classified from the CATALOG ---------------------------------------------------------------
  const re = { core: 0, staging: 0, neither: 0 }; let reDiff = 0; const six = [];
  for (const r of S.sourceCols) {
    const coreOk = r.core_target && catCols.has(r.core_target);
    const stagOk = catCols.has(`${r.staging_view}.${r.staging_column}`);
    const cls = coreOk ? 'core' : stagOk ? 'staging' : 'neither';
    re[cls]++;
    if (cls !== r.class) { reDiff++; add('source_class_mismatch', `${r.sheet}#${r.column_index}`, `static class ${r.class}; catalog-derived ${cls} (core target ${r.core_target || '-'}, staging ${r.staging_view}.${r.staging_column})`); }
    if (r.six_decision_id) six.push(`${r.six_decision_id}:${cls}`);
  }
  chk('2,306 source columns: catalog-derived class == static class on every row', reDiff === 0 && S.sourceCols.length === 2306, `rows ${S.sourceCols.length}; catalog-derived core ${re.core} staging ${re.staging} neither ${re.neither}; row diffs ${reDiff}`);

  // ---- explain -------------------------------------------------------------------------------------------------------------
  for (const d of diffs) for (const e of EXPLAINERS) if (e.cls.includes(d.cls) && e.test(d, ctx)) { d.explained = true; d.rule = e.id; d.reason = e.reason; break; }
  const unexplained = diffs.filter((d) => !d.explained);
  const byCls = {}; for (const d of diffs) { const k = d.cls + (d.explained ? ' [explained ' + d.rule + ']' : ' [UNEXPLAINED]'); byCls[k] = (byCls[k] || 0) + 1; }

  const stats = {
    static_live_objects: staticObjs.size, catalog_objects: catObjs.size,
    static_live_columns: live.filter((r) => !/^<.*>$/.test(r.column)).length, catalog_columns: catCols.size, columns_matched: colMatched,
    table_columns_type_compared: typeCompared, table_columns_type_equal: typeOk, table_columns_null_compared: nullCompared, table_columns_null_equal: nullOk,
    catalog_constraints: { PRIMARY_KEY: kcount.PK, UNIQUE: kcount.UQ, FOREIGN_KEY: kcount.FK, CHECK: kcount.CHECK, named_unique_indexes_matched: kcount.UIDX },
    static_constraints: { PRIMARY_KEY: sKeys.filter((k) => k.kind === 'PRIMARY KEY').length, UNIQUE: sKeys.filter((k) => k.kind === 'UNIQUE').length, FOREIGN_KEY: sKeys.filter((k) => k.kind === 'FOREIGN KEY').length, CHECK: sKeys.filter((k) => k.kind === 'CHECK').length, UNIQUE_INDEX: sKeys.filter((k) => /^UNIQUE INDEX/.test(k.kind)).length },
    catalog_indexes_total: idx.length, catalog_indexes_unique: idx.filter((i) => i.unique).length,
    triggers: { static_live: sTrig.size, catalog: cTrig.size, matched: trigMatched, constraint_triggers_catalog: conTrigCatalogTrg }, functions: { static: sFn.size, catalog: cFn.size },
    catalog_rls_tables: rlsOn.length, catalog_policies: (cat.policies || []).length,
    source_columns: S.sourceCols.length, catalog_derived: re, six_decision_columns: six,
    partial_views: [...partialViews], like_tables: [...likeTables],
    diffs_total: diffs.length, diffs_explained: diffs.length - unexplained.length, diffs_unexplained: unexplained.length, by_class: byCls
  };
  return { ok: unexplained.length === 0 && checks.every((c) => c.ok), diffs, unexplained, checks, stats };
}

function renderMarkdown(res, meta) {
  const L = [];
  L.push('# CATALOG-VS-STATIC (generated by tools/schema/catalog_compare.cjs; do not hand-edit)', '');
  L.push(`Local synthetic catalog of a disposable PostgreSQL (${meta.pg_version || '?'}), migrations applied: ${meta.applied || '?'}. **Structure only; not Live data, not data acceptance.**`, '');
  L.push('| check | result | detail |', '|---|---|---|');
  for (const c of res.checks) L.push(`| ${c.name} | ${c.ok ? 'PASS' : 'FAIL'} | ${c.detail} |`);
  L.push('', '## Counts', '', '```json', JSON.stringify(res.stats, null, 2), '```', '', `## Differences: ${res.diffs.length} (explained ${res.diffs.length - res.unexplained.length}, UNEXPLAINED ${res.unexplained.length})`, '');
  for (const d of res.diffs.slice(0, 400)) L.push(`- [${d.explained ? 'explained ' + d.rule : 'UNEXPLAINED'}] ${d.cls} ${d.object}: ${d.detail}${d.reason ? ' -- ' + d.reason : ''}`);
  return L.join('\n') + '\n';
}

module.exports = { compare, renderMarkdown, parseCsv, normStaticType, parseCatalogConstraint, EXPLAINERS };

if (require.main === module) {
  const a = process.argv; const get = (k) => { const i = a.indexOf(k); return i > 0 ? a[i + 1] : undefined; };
  const sd = get('--static-dir'), cf = get('--catalog'), xf = get('--indexes'), ap = get('--applied');
  if (!sd || !cf) { console.error('usage: --static-dir <schema_coverage out> --catalog <catalog.json> [--indexes <indexes.json>] [--applied <comma list>]'); process.exit(2); }
  const cat = JSON.parse(fs.readFileSync(cf, 'utf8').replace(/^﻿/, ''));
  const indexes = xf ? JSON.parse(fs.readFileSync(xf, 'utf8')) : [];
  const of = get('--objects'); const objects = of ? JSON.parse(fs.readFileSync(of, 'utf8')) : undefined;
  const res = compare({ staticDir: sd, catalog: cat, indexes, objects, appliedFiles: ap ? ap.split(',') : [] });
  process.stdout.write(renderMarkdown(res, {}));
  console.log(`SUMMARY catalog_compare unexplained=${res.unexplained.length} diffs=${res.diffs.length} checks_failed=${res.checks.filter((c) => !c.ok).length}`);
  process.exit(res.ok ? 0 : 1);
}
