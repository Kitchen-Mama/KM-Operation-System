'use strict';

// Exact, reversible display-only edits against Confirm main 184b81a7.
const helper = `
    // Existing numbers only: never allocate, persist, or infer a KM number.
    function poNumberText(value) {
        if (typeof value !== 'string' && !(typeof value === 'number' && isFinite(value))) return '';
        var text = String(value).trim();
        return /^(?:-+|n\\/a|null|undefined)$/i.test(text) ? '' : text;
    }
    function poNumbers(o) {
        var km = poNumberText(o.kmPoNo);
        var original = poNumberText(o.poNo) || poNumberText(o.purchaseOrderNo);
        return { km: km, original: original,
            primary: km || original || poNumberText(o.purchaseOrderId) || '--',
            label: km ? 'KM PO No' : (original ? 'PO No' : 'PO ID') };
    }
    function poNumberCaption(o) {
        var n = poNumbers(o);
        return n.label + ': ' + n.primary + (n.km && n.original ? ' | PO No: ' + n.original : '');
    }
    function poOriginalHtml(o) {
        var n = poNumbers(o);
        return n.km && n.original ? '<span style="display:block;white-space:normal;overflow-wrap:anywhere;word-break:break-word;">PO No: ' + esc(n.original) + '</span>' : '';
    }
`;

const edits = {};
function edit(file, before, after) { (edits[file] ||= []).push({ before, after }); }
const list = 'assets/js/pages/purchase-order-list.js';
const overview = 'assets/js/pages/purchase-order-overview.js';
const api = 'assets/js/api/operation-system-db-api.js';
for (const page of [list, overview]) {
    edit(page, "    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }", helper + "\n    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }");
}

edit(api, "        kmPoNo: String(r.km_po_no || '').trim(),",
    "        kmPoNo: String(r.km_po_no || '').trim() || String(r.km_purchase_order_no || '').trim(),");

edit(list, "        var tbody = document.getElementById('pol-tbody');\n        var note = document.getElementById('pol-mode-note');", `        var tbody = document.getElementById('pol-tbody');
        var numberSearch = document.getElementById('pol-f-sku');
        if (numberSearch) {
            numberSearch.placeholder = 'SKU / PO No / KM PO No';
            numberSearch.setAttribute('aria-label', 'SKU / PO No / KM PO No');
            var searchLabel = numberSearch.parentElement && numberSearch.parentElement.querySelector('label');
            if (searchLabel) searchLabel.textContent = 'SKU / PO No / KM PO No';
        }
        var note = document.getElementById('pol-mode-note');`);
edit(list, "            if (fSku && m.skuList.join(' ').toLowerCase().indexOf(fSku) === -1) return false;",
    "            if (fSku && m.skuList.concat([poNumbers(o).km, o.poNo, o.purchaseOrderNo, o.purchaseOrderId]).join(' ').toLowerCase().indexOf(fSku) === -1) return false;");
edit(list, "            var an = a.o.poNo || a.o.purchaseOrderNo || a.o.purchaseOrderId || '';\n            var bn = b.o.poNo || b.o.purchaseOrderNo || b.o.purchaseOrderId || '';",
    "            var an = poNumbers(a.o).primary;\n            var bn = poNumbers(b.o).primary;");
edit(list, "        var poNo = o.poNo || o.purchaseOrderNo || id;", "        var numbers = poNumbers(o), poNo = numbers.primary;");
edit(list, `            '<a href="#" class="pol-po-link" onclick="polOpenOverview(\\'' + esc(id) + '\\');return false;">' + dash(poNo) + '</a>' +`,
    `            '<a href="#" class="pol-po-link" style="display:block;max-width:200px;white-space:normal;overflow-wrap:anywhere;word-break:break-word;" onclick="polOpenOverview(\\'' + esc(id) + '\\');return false;">' + esc(numbers.label) + ': ' + dash(poNo) + '</a>' +
            '<span class="pol-secondary" style="max-width:200px;white-space:normal;overflow-wrap:anywhere;word-break:break-word;">' + poOriginalHtml(o) + '</span>' +`);
edit(list, "            var poNo = o.poNo || o.purchaseOrderNo || o.purchaseOrderId;", "            var numbers = poNumbers(o), poNo = numbers.primary;");
edit(list, "            var tip = poNo + '\\nSKUs:\\n' + (skuLines || '  --') +", "            var tip = poNumberCaption(o) + '\\nSKUs:\\n' + (skuLines || '  --') +");
edit(list, `            return '<div class="pol-gantt-lane" title="' + esc(tip) + '">' +
                '<div class="pol-gantt-label"><a href="#" class="pol-po-link" onclick="polOpenOverview(\\'' + esc(o.purchaseOrderId) + '\\');return false;">' + dash(poNo) + '</a></div>' +`,
    `            return '<div class="pol-gantt-lane" style="height:auto;min-height:24px;" title="' + esc(tip) + '">' +
                '<div class="pol-gantt-label" style="white-space:normal;overflow-wrap:anywhere;word-break:break-word;"><a href="#" class="pol-po-link" onclick="polOpenOverview(\\'' + esc(o.purchaseOrderId) + '\\');return false;">' + esc(numbers.label) + ': ' + dash(poNo) + '</a>' + poOriginalHtml(o) + '</div>' +`);
edit(list, "esc(o.purchaseOrderNo || id)", "esc(poNumberCaption(o))");
edit(list, "'<div class=\"pc-modal__head\"><h3>'", "'<div class=\"pc-modal__head\"><h3 style=\"min-width:0;white-space:normal;overflow-wrap:anywhere;word-break:break-word;\">'");

edit(overview, "                poNo: o.poNo || o.purchaseOrderNo || o.purchaseOrderId,", "                poNo: poNumbers(o).primary,");
edit(overview, "            if (state.po !== 'all' && m.poNo !== state.po) return false;", "            if (state.po !== 'all' && String(m.id) !== state.po) return false;");
edit(overview, `            var pos = models.map(function (m) { return m.poNo; }).sort();
            pSel.innerHTML = '<option value="all">All POs</option>' +
                pos.map(function (p) { return '<option value="' + esc(p) + '"' + (state.po === p ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('');`,
    `            var pos = models.slice().sort(function (a, b) { return String(a.poNo).localeCompare(String(b.poNo)); });
            pSel.style.maxWidth = '100%';
            pSel.style.minWidth = '0';
            pSel.style.width = '240px';
            if (pSel.parentElement) { pSel.parentElement.style.minWidth = '0'; pSel.parentElement.style.maxWidth = '100%'; }
            pSel.setAttribute('aria-label', 'KM PO No / PO No');
            var poLabel = pSel.parentElement && pSel.parentElement.querySelector('span');
            if (poLabel) poLabel.textContent = 'KM PO No / PO No';
            pSel.innerHTML = '<option value="all">All POs</option>' +
                pos.map(function (m) { return '<option value="' + esc(m.id) + '"' + (state.po === String(m.id) ? ' selected' : '') + '>' + esc(poNumberCaption(m.o)) + '</option>'; }).join('');`);
edit(overview, `            summaryItem('PO No', '<span class="po-no">' + esc(m.poNo) + '</span>') +`,
    `            summaryItem(poNumbers(m.o).label, '<span class="po-no" style="white-space:normal;overflow-wrap:anywhere;word-break:break-word;">' + esc(m.poNo) + '</span>' + poOriginalHtml(m.o)) +`);

const token = 'live-po-number-display-20261208-v1';
edit('index.html', 'assets/js/api/operation-system-db-api.js?v=live-confirm-main-20261208-v1', `assets/js/api/operation-system-db-api.js?v=${token}`);
for (const page of [list, overview]) edit('index.html', `${page}?v=po-production-orderdate-20261127-v1`, `${page}?v=${token}`);

function replaceOnce(source, before, after, context) {
    const at = source.indexOf(before);
    if (at < 0 || source.indexOf(before, at + before.length) >= 0) throw new Error('Expected exactly one match: ' + context);
    return source.slice(0, at) + after + source.slice(at + before.length);
}
function transform(file, source, reverse = false) {
    const changes = edits[file];
    if (!changes) throw new Error('File outside display scope: ' + file);
    return (reverse ? changes.slice().reverse() : changes).reduce((text, e, i) =>
        replaceOnce(text, reverse ? e.after : e.before, reverse ? e.before : e.after, file + ':' + i), source);
}
module.exports = { edits, transform, helper, token };
