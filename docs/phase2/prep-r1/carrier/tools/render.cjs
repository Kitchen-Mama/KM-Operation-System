'use strict';
// Writes TARGET-COLUMNS.csv, LEGACY-MAP.csv, CARRIER-FINAL.md (from design/final.src.md) and evidence/render-summary.json.
// Pure file generation inside this candidate directory. Must run under the no-io guard.
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const M = require('../design/model.cjs');

const esc = v => { const s = Array.isArray(v) ? v.join('; ') : String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = (head, rows) => '\uFEFF' + [head.join(',')].concat(rows.map(r => head.map(h => esc(r[h])).join(','))).join('\n') + '\n';
const md = s => String(s == null ? '' : (Array.isArray(s) ? s.join('<br>') : s)).replace(/\|/g, '\\|');

// TARGET-COLUMNS.csv
const head = ['table', 'ui_level', 'seq', 'column', 'type_proposal', 'nullable_proposal', 'default_proposal', 'unit_meaning', 'key_candidate', 'inherited_from', 'legacy_sources', 'disposition', 'column_state', 'rule_state', 'decision_source', 'pending', 'purpose_certainty'];
const trows = [];
for (const t of M.TABLES) t.columns.forEach((c, i) => trows.push(Object.assign({ table: t.table, ui_level: t.level, seq: i + 1 }, c)));
fs.writeFileSync(path.join(root, 'TARGET-COLUMNS.csv'), csv(head, trows));

// LEGACY-MAP.csv
const L = M.legacyMap();
const lhead = ['legacy_table', 'seq', 'legacy_column', 'action', 'target', 'id_handling', 'rule', 'note'];
fs.writeFileSync(path.join(root, 'LEGACY-MAP.csv'), csv(lhead, L));

// CARRIER-FINAL.md
function columnTable(t) {
  const out = ['| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  t.columns.forEach((c, i) => out.push('| ' + [i + 1, '`' + c.column + '`', c.type, c.nullable, c.default_proposal, c.unit_meaning, c.key_candidate, c.legacy_sources, c.column_state, c.rule_state, c.decision_source, c.pending].map(md).join(' | ') + ' |'));
  return out.join('\n');
}
function legacyTable(lt) {
  const out = ['| # | 舊欄 | 處理 | 去向 | ID 處理 | 依據 | 說明 |', '|---|---|---|---|---|---|---|'];
  L.filter(r => r.legacy_table === lt).forEach(r => out.push('| ' + [r.seq, '`' + r.legacy_column + '`', r.action, r.target, r.id_handling, r.rule, r.note].map(md).join(' | ') + ' |'));
  return out.join('\n');
}
const counts = {
  tables: M.TABLES.length,
  columns: trows.length,
  perTable: Object.fromEntries(M.TABLES.map(t => [t.table, t.columns.length])),
  pendingD15: trows.filter(r => r.column_state === 'PENDING_D15').length,
  ownerDirectionColumns: trows.filter(r => r.column_state === 'OWNER_DIRECTION').length,
  ruleConfirmed: trows.filter(r => r.rule_state === 'CONFIRMED').length,
  ruleProposed: trows.filter(r => r.rule_state === 'PROPOSED').length,
  ruleOpen: trows.filter(r => r.rule_state === 'OPEN').length,
  legacyColumns: L.length,
  legacyPerTable: Object.fromEntries(Object.entries(M.LEGACY_HEADERS).map(([k, v]) => [k, v.length])),
  legacyByAction: L.reduce((a, r) => (a[r.action] = (a[r.action] || 0) + 1, a), {}),
  legacyUnmapped: L.filter(r => r.action === 'UNMAPPED').length,
};
let src = fs.readFileSync(path.join(root, 'design/final.src.md'), 'utf8');
src = src.replace(/\{\{COLUMNS:([a-z_]+)\}\}/g, (_, t) => columnTable(M.TABLES.find(x => x.table === t)));
src = src.replace(/\{\{LEGACY:([a-z_]+)\}\}/g, (_, t) => legacyTable(t));
src = src.replace(/\{\{COUNT:([A-Za-z0-9_.]+)\}\}/g, (_, k) => { const v = k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), counts); if (v === undefined) throw Error('MISSING_COUNT ' + k); return String(v); });
{ const m = src.match(/\{\{[^}]*\}\}/); if (m) throw Error("UNRESOLVED_PLACEHOLDER " + m[0]); }
fs.writeFileSync(path.join(root, 'CARRIER-FINAL.md'), src);

fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence/render-summary.json'), JSON.stringify(Object.assign({ guardEvents: globalThis.__KM_OFFLINE_IO_EVENTS().length }, counts), null, 2) + '\n');
console.log(JSON.stringify(counts));
