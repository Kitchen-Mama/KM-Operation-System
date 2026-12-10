'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/request-order.js'), 'utf8');
test('Ongoing shows only numeric site supply, with zero when no site quantity; no markers or business-data mutation', () => {
    const code = extract(source, n => ['_roOngoingCellHtml', '_roFmt'].includes(n), () => false).map(x => x.text).join('\n');
    const c = vm.createContext({}); vm.runInContext(code, c);
    for (const [qty, expected] of [[null, '0'], [undefined, '0'], [0, '0'], [720, '720'], [1234, '1,234'], [-1, '0'], [NaN, '0']]) {
        const row = { totalOngoingOrders: qty, ongoingDetail: { review: [{ qty: 100 }], unallocated: [{ qty: 300 }], uncounted: [{ reason: 'UNKNOWN_PO_STATUS' }] } };
        const before = JSON.stringify(row); assert.equal(c._roOngoingCellHtml(row), expected); assert.equal(JSON.stringify(row), before);
    }
});
test('PO diagnostics and overseas flow remain present and separate from the Ongoing display', () => {
    assert.match(source, /Not counted: /); assert.match(source, /SKU unallocated/); assert.match(source, /SKU needs review/);
    assert.match(source, /function _roReadOverseasAllocation_\(item\)/);
    assert.match(source, /function _roOverseasDetailHtml_/);
    const ongoing = extract(source, n => n === '_roOngoingCellHtml', () => false)[0].text;
    assert.doesNotMatch(ongoing, /_roOverseas|thirdParty|incomingQty/);
    assert.match(source, /async function _roPrepareSendPlan_/);
});
