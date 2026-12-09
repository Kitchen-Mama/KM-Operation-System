'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const release = process.env.PO_RELEASE_ROOT ? path.resolve(process.env.PO_RELEASE_ROOT) : root;
// Explicit preassembly fallback only. CI/default checkout never uses another tree.
const base = process.env.PO_RELEASE_ROOT && process.env.BASE_MAIN_ROOT ? path.resolve(process.env.BASE_MAIN_ROOT) : null;
function resolve(rel) {
    const candidate = path.join(release, rel);
    if (fs.existsSync(candidate)) return candidate;
    if (base && fs.existsSync(path.join(base, rel))) return path.join(base, rel);
    throw new Error('Missing release dependency: ' + rel);
}
const read = rel => fs.readFileSync(resolve(rel), 'utf8').replace(/\r\n?/g, '\n');
const plain = value => JSON.parse(JSON.stringify(value));
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const shape = ast => JSON.stringify(ast, (key, value) => ['start', 'end', 'loc', 'raw'].includes(key) ? undefined : value);
function parser() {
    const module = { exports: {} };
    const source = process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
    if (!source) throw new Error('Node bundled Acorn unavailable');
    vm.runInNewContext(source, { module, exports: module.exports });
    return module.exports;
}
function loadBundle() {
    const ctx = vm.createContext({ console });
    vm.runInContext(read('assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs'), ctx);
    return ctx;
}
function loadGs(ctx, name) {
    vm.runInContext(read('assets/specs/active/apps-script/' + name + '.gs'), ctx, { filename: name + '.gs' });
    return ctx;
}
function builder() {
    const file = 'assets/tools/build-apps-script-bundle.js';
    const module = { exports: {} };
    vm.runInNewContext(read(file), { module, exports: module.exports, require: createRequire(resolve(file)), __dirname: path.dirname(resolve(file)), console });
    return module.exports;
}
function ledger(ctx, needs = [10, 10, 10, 0], upc = 40) {
    const plan = ctx.KMCALC.planMergedProduction({ needs, unitsPerCarton: upc });
    const row = { company: 'KM', country: 'US', marketplace: 'SHOPIFY', sku: 'TEST-SKU', calculation_status: 'READY',
        calculation_date: '2026-12-09', calculation_month: '2026-12', calculated_at: '2026-12-09 12:00:00',
        production_basis: plan.basis, production_units_per_carton: plan.unitsPerCarton };
    plan.periods.forEach((period, i) => {
        const p = 't' + (i + 1) + '_';
        row[p + 'month'] = '2027-0' + (i + 1);
        row[p + 'gap_qty'] = needs[i];
        row[p + 'new_production_need_qty'] = period.needQty;
        row[p + 'suggested_qty'] = period.batchQty;
        row[p + 'period_use_qty'] = period.useQty;
        row[p + 'carry_out_qty'] = period.carryOutQty;
    });
    return row;
}
module.exports = { root, release, resolve, read, plain, sha, shape, parser, loadBundle, loadGs, builder, ledger };
