'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repo = path.resolve(__dirname, '../..');
const base = process.env.BASE_MAIN_ROOT || repo;
const release = process.env.SHIPMENT_RELEASE_ROOT || repo;
const gs = 'assets/specs/active/apps-script/';
const { createWorld } = require(path.join(base, 'assets/tests/helpers/order-mainline-world.cjs'));
const read = (root, name) => fs.readFileSync(path.join(root, gs, name), 'utf8');
const pack = require(path.join(release, 'assets/js/core/mixed-carton-packing.js'));
const stamp = '2026-12-16 10:00:00';
const nextStamp = '2026-12-16 12:00:00';
const sid = 'SHIP-A';
const publicHandlers = ['22_shipment_dispatch_handlers.gs', '34_shipment_final_output_handlers.gs',
    '35_shipment_document_renderer.gs', '79_api_v1_po_import.gs', '83_api_v1_weekly_draft_lines.gs'];
const publicSources = publicHandlers.map(name => [name, read(base, name)]);
const editSource = read(release, '12_shipment_handlers.gs');
const active = row => row.shipment_id === sid && row.line_status !== 'removed';
const humanNote = id => 'Operator note ' + id + '\n[SC13_ASSIGN:DEST:FIXTURE:2026-12-16]';
const box = { length: 50, width: 40, height: 30, unit: 'cm', grossKg: 12 };

function world(status = 'draft') {
    const h = createWorld(), c = h.c;
    c.KMPACK = pack;
    c.jsonResponse_ = obj => ({ getContent: () => JSON.stringify(obj) });
    c.Utilities.parseDate = text => new Date(String(text).replace(' ', 'T') + '+08:00');
    for (const [filename, script] of publicSources) vm.runInContext(script, c, { filename });
    vm.runInContext(editSource, c, { filename: '12_shipment_handlers.gs' });
    c.shipmentTimestamp_ = () => nextStamp;

    const headerColumns = Array.from(new Set([...c.SHIPMENTS_HEADERS_, 'rate_card_version']));
    const header = { shipment_id: sid, shipment_no: 'S-EXAMPLE', status, updated_at: stamp,
        source_warehouse_id: 'FACTORY-A', destination_warehouse_id: 'DEST', company: 'KM', country: 'US',
        marketplace: 'Shopify', shipment_total_qty: 170, shipment_total_cartons: 16, note: 'Shipment note' };
    h.sheet('shipments', headerColumns, [header, { ...header, shipment_id: 'OTHER', note: 'Unaffected header' }]);
    const inputs = [{ id: 'PLAN-A', sku: 'SKU-A', quantity: 140 }, { id: 'PLAN-B', sku: 'SKU-B', quantity: 20 }]
        .map(line => ({ ...line, note: humanNote(line.id), unitsPerCarton: 10, itemKg: .25, series: 'SERIES-A', box }));
    const groups = [{ id: 'P1:MIXED', representativeId: 'PLAN-A',
        members: inputs.map(line => ({ lineId: line.id, quantity: 10 })) }];
    const lines = pack.annotate(inputs, groups).map(line => ({
        shipment_id: sid, shipment_line_id: 'SHIP-' + line.id, shipping_plan_line_id: line.id, sku: line.sku,
        shipment_qty: line.quantity, factory_stock_allocation_qty: line.quantity, line_status: 'active',
        shipment_carton_qty: line.ownedCartons, shipment_carton_cbm: line.cbm, gross_weight: line.grossKg, net_weight: line.netKg,
        note: line.note, updated_at: stamp
    }));
    const ordinary = { shipment_id: sid, shipment_line_id: 'SHIP-ORD', sku: 'SKU-C', line_status: 'active',
        shipment_qty: 10, factory_stock_allocation_qty: 10, shipment_carton_qty: 1, shipment_carton_cbm: .06,
        gross_weight: 12, net_weight: 2.5, note: 'Ordinary note', updated_at: stamp };
    const lineColumns = [...c.SHIPMENT_LINES_HEADERS_, 'line_status'];
    h.sheet('shipment_lines', lineColumns, lines.concat(ordinary,
        { ...ordinary, shipment_line_id: 'REMOVED', line_status: 'removed', note: 'Do not touch removed rows [KMPACK1:broken]' },
        { ...ordinary, shipment_id: 'OTHER', shipment_line_id: 'OTHER-LINE', note: 'Foreign note' }));
    h.sheet('shipment_line_allocations', ['shipment_line_id', 'allocation_status'], [
        { shipment_line_id: 'SHIP-PLAN-A', allocation_status: 'reserved' },
        { shipment_line_id: 'OTHER-LINE', allocation_status: 'executed' }
    ]);
    h.sheet('overseas_inventory_movements', ['movement_type', 'reference_id']);
    h.sheet('factory_stock', h.tables.factory_stock.grid[0], inputs.map(line => ({
        factory_stock_id: line.id, warehouse_id: 'FACTORY-A', sku: line.sku,
        fac_current_stock: 200, fac_reserved_stock: line.quantity
    })));
    const call = body => JSON.parse(c.handleUpdateShipment_(body).getContent());
    const layout = () => c.mcpShipment_(h.ss, sid);
    return { ...h, call, layout, headerColumns, lineColumns };
}

function request(h, extra = {}) {
    let number = 101;
    const packing_carton_numbers = [...h.layout().blocks].reverse().map(block => {
        const start = number, end = start + block.cartons - 1;
        number = end + 3;
        return { blockId: block.id, start, end };
    });
    return { action: 'updateShipment', shipment_id: sid, expected_updated_at: stamp,
        actor: 'fixture', packing_carton_numbers, ...extra };
}

const rowSnapshot = h => JSON.stringify(Object.fromEntries(Object.entries(h.tables).map(([name, sheet]) => [name, sheet.grid])));
const stockSnapshot = h => JSON.stringify(['factory_stock', 'factory_stock_movements', 'shipment_line_allocations',
    'overseas_inventory_movements'].map(name => h.rows(name)));
const stripWriteFields = ({ note, updated_at, ...row }) => row;
const ranges = layout => Array.from(layout.blocks, b => ({ blockId: b.id, start: b.start, end: b.end }))
    .sort((a, b) => a.blockId.localeCompare(b.blockId));
const submittedRanges = body => body.packing_carton_numbers.slice()
    .sort((a, b) => a.blockId.localeCompare(b.blockId));

function rejectsWithoutWrites(h, body, code) {
    const before = rowSnapshot(h), writes = h.writes();
    const result = h.call({ ...body, booking_no: 'Must not be stored' });
    assert.equal(result.success, false, JSON.stringify(result));
    assert.equal(result.zero_write, true, JSON.stringify(result));
    assert.equal(result.writes_may_have_landed, undefined);
    if (code) assert.equal(result.code, code, JSON.stringify(result));
    assert.equal(h.writes(), writes);
    assert.equal(rowSnapshot(h), before);
    return result;
}

test('Save renumbers 16 physical cartons; the canonical readback and document models retain the ranges', () => {
    const h = world(), original = h.rows('shipment_lines'), stock = stockSnapshot(h), originalHeader = h.rows('shipments');
    const before = h.layout(), body = request(h, { source_warehouse_id: 'FACTORY-A', booking_no: 'BOOK-16' });
    const log = [];
    for (const name of ['shipments', 'shipment_lines']) {
        const sheet = h.tables[name];
        sheet.beforeWrite = ({ row, col }) => log.push([name, row, sheet.grid[0][col - 1]]);
    }
    assert.equal(before.physicalCartons, 16);
    const locks = h.lockCalls(), writes = h.writes();
    const result = h.call(body);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.data.lines_updated, 2);
    assert.equal(h.lockCalls() - locks, 1);
    assert.notEqual(result.data.updated_at, stamp);
    assert.deepEqual(log.filter(([name]) => name === 'shipment_lines'), [
        ['shipment_lines', 2, 'note'], ['shipment_lines', 2, 'updated_at'],
        ['shipment_lines', 3, 'note'], ['shipment_lines', 3, 'updated_at']
    ]);
    assert.deepEqual(log.filter(([name]) => name === 'shipments'), [
        ['shipments', 2, 'booking_no'], ['shipments', 2, 'updated_by'], ['shipments', 2, 'updated_at']
    ]);
    assert.equal(h.writes() - writes, log.length, 'no additional cell, quantity, stock, or ledger writes');
    const saved = h.rows('shipment_lines');
    assert.deepEqual(saved.map(stripWriteFields), original.map(stripWriteFields));
    for (const row of saved.slice(0, 2)) {
        assert.equal(pack.clean(row.note), humanNote(row.shipping_plan_line_id));
        assert.equal(row.updated_at, nextStamp);
        assert.deepEqual(pack.metadata(row.note).cartonNumbers, submittedRanges(body));
    }
    assert.deepEqual(saved.slice(2), original.slice(2));
    assert.equal(stockSnapshot(h), stock);
    const [header, other] = h.rows('shipments');
    assert.equal(header.status, 'draft');
    assert.equal(header.source_warehouse_id, originalHeader[0].source_warehouse_id);
    assert.equal(header.shipment_total_qty, 170);
    assert.equal(header.shipment_total_cartons, 16);
    assert.equal(header.booking_no, 'BOOK-16');
    assert.equal(header.updated_at, nextStamp);
    assert.deepEqual(other, originalHeader[1]);
    const fresh = h.layout();
    assert.equal(fresh.physicalCartons, 16);
    assert.deepEqual(ranges(fresh), submittedRanges(body));
    assert.equal(h.c.shipmentValidateCartons_(h.ss, sid, true).ok, true);

    const snapshot = { header: { ...header, snapshot_id: 'SNAP', shipper_legal_name: 'Factory', consignee_name: 'Warehouse' },
        readiness: { shipping_detail: { status: 'READY' }, packing_list: { status: 'READY' }, commercial_invoice: { status: 'READY' } },
        po_lineage: [], lines: saved.filter(active).map(row => ({ ...row, cbm: row.shipment_carton_cbm,
            declared_currency: 'USD', declared_unit_value: 2, hs_code: '8509', country_of_origin: 'CN' })) };
    for (const family of ['SHIPDETAIL', 'CI', 'PL', 'BOOKING']) {
        const doc = h.c.docRenderByClass_(family, snapshot);
        assert.equal(doc.ok, true, JSON.stringify(doc));
        assert.equal(doc.header.totals.cartons, 16);
        assert.equal(doc.header.totals.qty, 170);
        for (const range of submittedRanges(body)) {
            const lines = doc.lines.filter(line => line.packing_group === range.blockId);
            assert(lines.length > 0, family + ': missing ' + range.blockId);
            for (const line of lines) assert.deepEqual([Number(line.carton_no_start), Number(line.carton_no_end)], [range.start, range.end]);
        }
    }
});

test('ready-to-ship renumbering saves while stale and missing version tokens are refused', () => {
    const h = world('ready_to_ship');
    const body = request(h);
    rejectsWithoutWrites(h, { ...body, expected_updated_at: '2026-12-16 09:00:00' }, 'EDIT_CONFLICT');
    rejectsWithoutWrites(h, { ...body, expected_updated_at: '' }, 'EDIT_TOKEN_REQUIRED');
    const result = h.call(body);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.data.status, 'ready_to_ship');
    rejectsWithoutWrites(h, body, 'EDIT_CONFLICT');
});

for (const [status, code] of [['shipped', 'SHIPMENT_FROZEN_AFTER_DISPATCH'], ['cancelled', 'SHIPMENT_NOT_EDITABLE'], ['hold', 'SHIPMENT_NOT_EDITABLE']]) {
    test(status + ' cannot renumber', () => {
        const h = world(status);
        rejectsWithoutWrites(h, request(h), code);
    });
}

for (const evidence of ['allocation', 'movement', 'missing table']) {
    test('draft renumber is fail-closed with dispatch evidence: ' + evidence, () => {
        const h = world(), body = request(h);
        if (evidence === 'allocation') h.put('shipment_line_allocations', 'shipment_line_id', 'SHIP-PLAN-A', 'allocation_status', 'executed');
        if (evidence === 'movement') h.tables.overseas_inventory_movements.appendRow(['shipment_out', sid]);
        if (evidence === 'missing table') delete h.tables.overseas_inventory_movements;
        rejectsWithoutWrites(h, body, evidence === 'missing table' ? 'SHIPMENT_DISPATCH_STATE_UNKNOWN' : 'SHIPMENT_FROZEN_AFTER_DISPATCH');
    });
}

for (const [name, edit, code] of [
    ['missing block', p => p.pop(), 'MIXED_CARTON_NUMBERING_INVALID'],
    ['duplicate block', p => { p[1] = { ...p[0] }; }, 'MIXED_CARTON_NUMBERING_INVALID'],
    ['foreign block', p => { p[0].blockId = 'ORDINARY:OTHER-LINE'; }, 'MIXED_CARTON_NUMBERING_INVALID'],
    ['wrong carton span', p => { p[0].end++; }, 'MIXED_CARTON_NUMBERING_INVALID'],
    ['overlap', p => { const span = p[1].end - p[1].start; p[1].start = p[0].start; p[1].end = p[1].start + span; }, 'MIXED_CARTON_NUMBERING_OVERLAP'],
    ['numeric text start', p => { p[0].start = String(p[0].start); }, 'MIXED_CARTON_NUMBERING_INVALID'],
    ['blank start', p => { p[0].start = ''; }, 'MIXED_CARTON_NUMBERING_INVALID'],
    ['null end', p => { p[0].end = null; }, 'MIXED_CARTON_NUMBERING_INVALID']
]) {
    test(name + ' refuses the entire Save before any business write', () => {
        const h = world(), body = request(h);
        edit(body.packing_carton_numbers);
        rejectsWithoutWrites(h, body, code);
    });
}

test('scope damage, corrupt packing, and an unreadable row identity fail closed', () => {
    for (const [field, value] of [['shipment_qty', 139], ['shipment_line_id', ''], ['shipment_id', 'OTHER'],
        ['note', 'Corrupt [KMPACK1:broken]'], ['shipment_line_id', 'OTHER-LINE']]) {
        const h = world(), body = request(h);
        h.put('shipment_lines', 'shipment_line_id', 'SHIP-PLAN-A', field, value);
        rejectsWithoutWrites(h, body);
    }
});

test('opaque source edits and per-SKU edits cannot be mixed with numbering', () => {
    const h = world(), body = request(h);
    rejectsWithoutWrites(h, { ...body, source_warehouse_id: 'FACTORY-B' }, 'MIXED_PACKING_SOURCE_CHANGE');
    const lines = [{ shipment_line_id: 'SHIP-PLAN-A', carton_no_start: 1, carton_no_end: 14 }];
    rejectsWithoutWrites(h, { ...body, lines }, 'MIXED_CARTON_NUMBERING_AUTOMATIC');
    const { packing_carton_numbers, ...legacy } = body;
    rejectsWithoutWrites(h, { ...legacy, lines }, 'MIXED_CARTON_NUMBERING_AUTOMATIC');
    rejectsWithoutWrites(h, { ...body, status: 'shipped' }, 'USE_CONFIRM_SHIPMENT');
});

test('ordinary shipment rejects the new field and keeps the existing per-SKU writer', () => {
    const h = world(), body = request(h);
    h.sheet('shipment_lines', h.lineColumns, h.rows('shipment_lines').filter(row => row.shipment_line_id === 'SHIP-ORD'));
    rejectsWithoutWrites(h, body);
    const { packing_carton_numbers, ...legacy } = body;
    const result = h.call({ ...legacy, lines: [{ shipment_line_id: 'SHIP-ORD', carton_no_start: 42, carton_no_end: 42 }] });
    assert.equal(result.success, true, JSON.stringify(result));
    const [line] = h.rows('shipment_lines');
    assert.deepEqual([line.carton_no_start, line.carton_no_end, line.note], [42, 42, 'Ordinary note']);
});

test('failure during the second note write reports possibly landed writes and does not retry', () => {
    const h = world(), body = request(h), stock = stockSnapshot(h);
    const sheet = h.tables.shipment_lines, original = h.rows('shipment_lines');
    let attempts = 0;
    sheet.beforeWrite = ({ col }) => {
        if (sheet.grid[0][col - 1] === 'note' && ++attempts === 2) throw new Error('Injected second note failure');
    };
    const result = h.call(body);
    assert.equal(result.code, 'SHIPMENT_UPDATE_FAILED', JSON.stringify(result));
    assert.equal(result.writes_may_have_landed, true);
    assert.equal(result.zero_write, undefined);
    assert.equal(result.updated_at_moved, true);
    assert.equal(attempts, 2);
    assert.equal(stockSnapshot(h), stock);
    const saved = h.rows('shipment_lines');
    assert.deepEqual(saved.map(stripWriteFields), original.map(stripWriteFields));
    assert(pack.metadata(saved[0].note).cartonNumbers);
    assert.equal(saved[1].note, original[1].note);
    assert.throws(() => h.layout(), /MIXED_CARTON_NUMBERING_CONFLICT/);
    rejectsWithoutWrites(h, { ...body, expected_updated_at: h.rows('shipments')[0].updated_at }, 'MIXED_CARTON_NUMBERING_CONFLICT');
    assert.equal(attempts, 2);
});

test('a silently lost note is not reported as saved', () => {
    const h = world(), body = request(h), sheet = h.tables.shipment_lines;
    const old = h.rows('shipment_lines')[0].note;
    const baseRange = sheet.getRange;
    sheet.getRange = (row, col, ...args) => {
        const range = baseRange(row, col, ...args);
        if (row === 2 && sheet.grid[0][col - 1] === 'note') range.setValue = () => {};
        return range;
    };
    const result = h.call(body);
    assert.equal(result.code, 'SHIPMENT_UPDATE_FAILED', JSON.stringify(result));
    assert.equal(result.writes_may_have_landed, true);
    assert.equal(result.updated_at_moved, true);
    assert.equal(h.rows('shipment_lines')[0].note, old);
    assert(pack.metadata(h.rows('shipment_lines')[1].note).cartonNumbers);
});
