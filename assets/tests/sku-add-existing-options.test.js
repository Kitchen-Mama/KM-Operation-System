// Run: node assets/tests/sku-add-existing-options.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/pages/sku-details.js'), 'utf8');
const elements = {};
const context = vm.createContext({
    document: { getElementById: id => elements[id] },
    window: { KM: { DB: { getSkuDetails: () => [{ series: 'STALE', category: 'Legacy' }] } } },
    setTimeout: fn => fn()
});
const accessors = source.slice(source.indexOf('var _skReadModel ='), source.indexOf('function _skGetTaxReferralRates'));
const escape = source.slice(source.indexOf('function _skuEsc('), source.indexOf('\n', source.indexOf('function _skuEsc(')));
const combos = source.slice(source.indexOf('function _skuDistinctValues('), source.indexOf('function _skuBuildComboAddDialog('));
vm.runInContext(accessors + '\n' + escape + '\nvar _skuComboData = {};\n' + combos, context);

function mount(kind, value) {
    const id = 'sku-f-' + kind;
    const markup = context._skuComboControl(kind, value || '', kind, kind);
    elements[id] = {
        value: value || '', attrs: {},
        setAttribute(name, value) { this.attrs[name] = value; }
    };
    elements[id + '-list'] = { hidden: true, innerHTML: '', querySelectorAll: () => [] };
    assert.ok(markup.includes("onfocus=\"skuComboFilter('" + id + "', true)\""), 'focus opens the full list');
    return { id, input: elements[id], list: elements[id + '-list'], data: context._skuComboData[id] };
}
function values(kind) { return Array.from(context._skuDistinctValues(kind)); }
const rows = [
    { raw: { series: ' CO1100 ', category: 'Electric Can Opener' } },
    { raw: { series: 'co1100', category: 'electric can opener' } },
    { series: 'SP10', category: 'Silicone Products' },
    { series: 'SP2', category: 'Cutting Board' },
    { series: ' ', category: null }
];
context._skReadModel = { skuDetails: rows };
assert.deepEqual(values('series'), ['CO1100', 'SP2', 'SP10']);
assert.deepEqual(values('category'), ['Cutting Board', 'Electric Can Opener', 'Silicone Products']);
assert.ok(!values('series').includes('STALE'), 'scoped workspace takes precedence over the legacy cache');

for (const kind of ['series', 'category']) {
    const combo = mount(kind);
    context.skuComboFilter(combo.id, true);
    for (const value of values(kind)) assert.ok(combo.list.innerHTML.includes('data-val="' + value + '"'));
    assert.equal(combo.list.hidden, false);
    assert.equal(combo.input.attrs['aria-expanded'], 'true');
    assert.ok(combo.list.innerHTML.includes('data-action="add"'), 'new values remain available');
}

const restored = mount('series', 'CO1100');
context.skuComboFilter(restored.id, true);
assert.ok(restored.list.innerHTML.includes('data-val="SP2"'), 'restored draft does not hide other existing series');
assert.equal(restored.input.value, 'CO1100');
assert.equal(restored.data.value, 'CO1100');
restored.input.value = 'sp';
context.skuComboFilter(restored.id);
assert.ok(restored.list.innerHTML.includes('data-val="SP2"'));
assert.ok(!restored.list.innerHTML.includes('data-val="CO1100"'), 'typing still filters case-insensitively');
assert.equal(restored.data.value, 'CO1100', 'search text is never committed');
context.skuComboBlur(restored.id);
assert.equal(restored.input.value, 'CO1100', 'blur preserves the committed draft');
context.skuComboKey(restored.id, { key: 'ArrowDown', preventDefault() {} });
assert.ok(restored.list.innerHTML.includes('data-val="SP10"'), 'keyboard opening also shows all existing options');
context.skuComboPick(restored.id, { getAttribute: key => key === 'data-val' ? 'SP2' : null });
assert.equal(restored.data.value, 'SP2');
assert.equal(restored.input.value, 'SP2');

context._skReadModel = { skuDetails: [] };
const early = mount('series', 'CO1100');
assert.deepEqual(Array.from(early.data.persisted), []);
context._skReadModel = { skuDetails: rows };
context.skuComboFilter(early.id, true);
assert.ok(early.list.innerHTML.includes('data-val="SP10"'), 'options refresh after a late workspace response');
assert.deepEqual(Array.from(context._skuComboOptions(early.data)), ['CO1100', 'SP2', 'SP10'], 'late loading does not duplicate restored temporary values');
early.data.temp.push('CUSTOM');
context.skuComboFilter(early.id, true);
assert.ok(early.list.innerHTML.includes('data-val="CUSTOM"'), 'temporary new values survive refresh');
assert.equal(early.data.value, 'CO1100');
assert.equal(rows.length, 5, 'no SKU rows were added or changed');
assert.deepEqual(values('series'), ['CO1100', 'SP2', 'SP10'], 'temporary values are not persisted');

context._skReadModel = null;
assert.deepEqual(values('series'), ['STALE'], 'legacy fallback remains supported');
console.log('PASS: existing Series/Category options, draft preservation, late reads, filtering, selection and keyboard');
