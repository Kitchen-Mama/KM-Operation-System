'use strict';
// Pure helpers. No network, no product code. Reads only the two named Local design CSVs passed by path.
const fs = require('node:fs'), path = require('node:path');
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.map(r => { if (r.length !== head.length) throw Error('CSV_WIDTH'); return Object.fromEntries(head.map((h, i) => [h, r[i]])); });
}
const esc = v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
const HEAD = ['card', 'tab', 'physical_name', 'tab_role', 'seq', 'column', 'field_id', 'source_columns', 'meaning', 'meaning_basis', 'key_candidate', 'now', 'final', 'gate', 'destination', 'authority', 'refs', 'open_note'];
const toCsv = rows => HEAD.join(',') + '\n' + rows.map(r => HEAD.map(h => esc(String(r[h] ?? ''))).join(',')).join('\n') + '\n';
function build(card, inputs) {
  const read = f => parseCsv(fs.readFileSync(path.join(inputs, f), 'utf8'));
  const cols = read('FINAL-COLUMNS.csv').filter(r => card.sourceTabs.includes(r.target_table));
  const legacy = read('LEGACY-DISPOSITION.csv');
  const out = [], sources = new Set();
  for (const tab of card.sourceTabs) {
    const meta = card.tabs[tab]; let seq = 0;
    for (const r of cols.filter(x => x.target_table === tab)) {
      const isNew = r.column_status === 'NEW_CANDIDATE';
      const id = isNew ? 'NEW:' + meta.name + '.' + r.column : r.source_columns;
      const o = (card.overrides[meta.name] || {})[r.column] || {};
      const row = {
        card: card.id, tab: meta.name, physical_name: meta.physical || '', tab_role: meta.role, seq: ++seq, column: r.column, field_id: id,
        source_columns: r.source_columns, meaning: o.meaning || r.purpose, meaning_basis: o.basis || (r.purpose_certainty === 'DOC' ? 'PRIOR_DOC' : 'NAME_INFERRED'),
        key_candidate: r.key_candidate, now: isNew ? 'NOT_PRESENT' : 'KEEP',
        final: o.final || (isNew ? meta.newFinal || 'PROPOSED' : meta.final || 'STAY'), gate: o.gate || '', destination: o.to || (isNew ? '' : meta.name + '.' + r.column),
        authority: o.authority || (isNew ? 'PROPOSAL' : 'SOURCE_HEADER'), refs: o.refs || '', open_note: o.note !== undefined ? o.note : r.pending
      };
      if (!isNew) { if (sources.has(id)) throw Error('DUP ' + id); sources.add(id); }
      out.push(row);
    }
    for (const a of (card.additions[meta.name] || [])) out.push({
      card: card.id, tab: meta.name, physical_name: meta.physical || '', tab_role: meta.role, seq: ++seq, column: a.column, field_id: 'NEW:' + meta.name + '.' + a.column,
      source_columns: a.from || '', meaning: a.meaning, meaning_basis: 'PROPOSED_HERE', key_candidate: a.key || '', now: 'NOT_PRESENT', final: a.final || 'PROPOSED', gate: a.gate || '',
      destination: meta.name + '.' + a.column, authority: 'PROPOSAL', refs: a.refs || '', open_note: a.note || ''
    });
  }
  const used = new Set();
  for (const [t, m] of Object.entries(card.overrides)) for (const c of Object.keys(m)) { if (!out.some(r => r.tab === t && r.column === c)) throw Error('OVERRIDE_NO_FIELD ' + t + '.' + c); used.add(t + '.' + c); }
  const expected = legacy.filter(r => card.legacyTables.includes(r.source_table)).map(r => r.source_table + '.' + r.source_column);
  const missing = expected.filter(x => !sources.has(x)), extra = [...sources].filter(x => !expected.includes(x));
  if (missing.length || extra.length) throw Error('LEGACY_ACCOUNTING ' + JSON.stringify({ missing, extra }));
  for (const r of out) if (r.final === 'LEAVE_AFTER_GATE' && (!r.gate || !r.destination)) throw Error('LEAVE_WITHOUT_GATE ' + r.field_id);
  return { rows: out, expected: expected.length };
}
function tabStats(rows) {
  const s = {};
  for (const r of rows) {
    const t = s[r.tab] = s[r.tab] || { role: r.tab_role, source: 0, proposed: 0, option: 0, leave: 0, named: 0 };
    if (r.now === 'KEEP') t.source++; if (r.final === 'PROPOSED') t.proposed++; if (r.final === 'OPTION') t.option++;
    if (r.final === 'LEAVE_AFTER_GATE') t.leave++; if (r.meaning_basis === 'NAME_INFERRED') t.named++;
  }
  for (const t of Object.values(s)) { t.first = t.source + t.proposed; t.afterGates = t.first - t.leave; }
  return s;
}
const cell = v => String(v || '').replace(/\|/g, '\\|');
function renderTabs(card, rows) {
  const s = tabStats(rows), L = [];
  L.push('| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |', '|---|---|---:|---:|---:|---:|---:|---:|');
  for (const [n, t] of Object.entries(s)) {
    const on = t.role === 'FINAL';
    L.push(`| ${n} | ${card.roles[t.role]} | ${t.source} | ${t.proposed} | ${on ? t.first : '—'} | ${on ? t.leave : '—'} | ${on ? t.afterGates : '—'} | ${t.named} |`);
  }
  for (const n of Object.keys(s)) {
    const mine = rows.filter(r => r.tab === n), t = s[n];
    L.push('', `### ${n}${mine[0].physical_name ? `（實體名 \`${mine[0].physical_name}\`，不改名）` : ''}`, '');
    if (t.role === 'FINAL') {
      L.push(`**最終候選表頭（${t.afterGates} 欄；\`＋\` 是尚未核准的提案欄）**`, '', '```text', mine.filter(r => ['STAY', 'PROPOSED'].includes(r.final)).map(r => (r.final === 'PROPOSED' ? '＋' : '') + r.column).join(', '), '```');
    } else if (t.role === 'OPTION') L.push(`**選項表頭（${mine.length} 欄，未採用、不計入最終候選）**`, '', '```text', mine.map(r => r.column).join(', '), '```');
    else L.push(`**${card.roles[t.role]}：原表頭全部保留（${mine.length} 欄）**`, '', '```text', mine.map(r => r.column).join(', '), '```');
    const lv = mine.filter(r => r.final === 'LEAVE_AFTER_GATE');
    if (lv.length) { L.push('', '條件通過前全部保留；通過後才可退：', '', '| 欄位 | 改從哪裡讀 | 條件 |', '|---|---|---|'); lv.forEach(r => L.push(`| ${r.column} | ${cell(r.destination)} | ${r.gate} |`)); }
    const nw = mine.filter(r => r.now === 'NOT_PRESENT');
    if (nw.length) { L.push('', '| 提案欄 | 作用 | 值的來源 | 狀態 |', '|---|---|---|---|'); nw.forEach(r => L.push(`| ${r.column} | ${cell(r.meaning)} | ${cell(r.source_columns) || '新值'} | ${r.final === 'OPTION' ? '選項，未列入表頭' : '提案，未准'} |`)); }
    if (t.role !== 'FINAL') { const mv = mine.filter(r => r.now === 'KEEP' && r.destination !== n + '.' + r.column); if (mv.length) { L.push('', '| 舊欄位 | 對應候選 | 註 |', '|---|---|---|'); mv.forEach(r => L.push(`| ${r.column} | ${cell(r.destination)} | ${cell(r.open_note)} |`)); } }
  }
  return L.join('\n');
}
const BEGIN = '<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->', END = '<!-- TABS:END -->';
function inject(md, block) { const a = md.indexOf(BEGIN), b = md.indexOf(END); if (a < 0 || b < a) throw Error('MARKERS'); return md.slice(0, a + BEGIN.length) + '\n\n' + block + '\n\n' + md.slice(b); }
module.exports = { parseCsv, toCsv, build, tabStats, renderTabs, inject, HEAD };
