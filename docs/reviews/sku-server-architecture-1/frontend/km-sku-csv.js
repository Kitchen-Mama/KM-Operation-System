/* C0-SKU-INTERACTIONS-R1 — CSV for the SKU status template (EX05 export, EX06 import preview). CANDIDATE. No DOM, no I/O.
 *
 * stringify(rows): RFC 4180 — every cell quoted, '"' doubled, CRLF row separator, a UTF-8 BOM is NOT added here (the caller's
 *   download adds it). Spreadsheet formula injection (CWE-1236): a cell whose first character is = + - @ TAB or CR gets a leading
 *   apostrophe, so a spreadsheet shows it as text. A newline inside a value stays inside its quotes (one cell, one row).
 * parse(text): RFC 4180 strict — quoted cells may hold commas, doubled quotes and newlines; a quote inside an unquoted cell, text
 *   after a closing quote, or an unterminated quote is REFUSED with the 1-based line where it starts (never guessed). A leading BOM
 *   is dropped. Line endings CRLF / LF / CR are accepted. stringify() also escapes a value that itself starts with an apostrophe, and
 *   parse() removes exactly one leading apostrophe from a QUOTED cell when it is followed by a guarded character or another
 *   apostrophe, so an exported template round-trips byte for byte.
 * Why not the legacy parseCSVLine (Main assets/js/utils/sku-overrides.js): it splits the file into lines BEFORE parsing, so a quoted
 *   newline breaks a row, and it accepts stray quotes silently. The legacy template semantics (header row, required columns,
 *   duplicate rows, new / update / error preview, refuse an unknown universe) are kept in km-sku-workspace.js previewImport.
 */
(function (root) {
  'use strict';
  var GUARD = /^[=+\-@\t\r]/;
  function cell(v) {
    var t = v == null ? '' : String(v);
    if (GUARD.test(t) || t.charAt(0) === "'") t = "'" + t;     // a value that itself starts with ' is escaped too, so parse() is exact
    return '"' + t.replace(/"/g, '""') + '"';
  }
  function stringify(rows) { return rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n'; }
  function unguard(t) { return t.length > 1 && t.charAt(0) === "'" && (GUARD.test(t.slice(1)) || t.charAt(1) === "'") ? t.slice(1) : t; }
  function parse(text) {
    if (typeof text !== 'string') return { ok: false, code: 'NOT_TEXT', line: 0 };
    var s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    var rows = [], row = [], cur = '', i = 0, line = 1, quoted = false, inQ = false, after = false, cellLine = 1;
    function endCell() { row.push(quoted ? unguard(cur) : cur); cur = ''; quoted = false; after = false; }
    function endRow() { endCell(); rows.push(row); row = []; }
    while (i < s.length) {
      var ch = s.charAt(i);
      if (inQ) {
        if (ch === '"') { if (s.charAt(i + 1) === '"') { cur += '"'; i += 2; continue; } inQ = false; after = true; i++; continue; }
        if (ch === '\n' || (ch === '\r' && s.charAt(i + 1) !== '\n')) line++;
        cur += ch; i++; continue;
      }
      if (ch === ',') { endCell(); i++; continue; }
      if (ch === '\r' || ch === '\n') { endRow(); i += ch === '\r' && s.charAt(i + 1) === '\n' ? 2 : 1; line++; continue; }
      if (after) return { ok: false, code: 'TEXT_AFTER_CLOSING_QUOTE', line: line };
      if (ch === '"') { if (cur !== '') return { ok: false, code: 'QUOTE_IN_UNQUOTED_CELL', line: line }; inQ = true; quoted = true; cellLine = line; i++; continue; }
      cur += ch; i++;
    }
    if (inQ) return { ok: false, code: 'UNTERMINATED_QUOTE', line: cellLine };
    if (cur !== '' || quoted || row.length) endRow();
    return { ok: true, rows: rows };
  }
  var api = { stringify: stringify, parse: parse, GUARD: GUARD };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuCsv = api;
})(typeof window !== 'undefined' ? window : this);
