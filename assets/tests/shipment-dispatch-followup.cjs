'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parts } = require('./helpers/write-command-flight-world.cjs');

function world(proofs) {
    let now = 1000, next = 0, reads = 0, writes = 0, renders = 0;
    const timers = new Map(), nodes = {}, hold = {}, notes = [];
    const status = { isConnected: true, style: {}, textContent: '', innerHTML: '' };
    const go = { disabled: false, textContent: '', cloneNode() { return { style: {} }; }, replaceWith(view) { nodes['sh-confirm-go'] = view; } };
    const cancel = { disabled: false };
    nodes['sh-confirm-status'] = status;
    nodes['sh-confirm-go'] = go;
    const c = vm.createContext({ console, Promise, Date: { now: () => now },
        setTimeout(fn, ms) { const id = ++next; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        document: { getElementById: id => nodes[id] || null },
        localStorage: { getItem: id => hold[id] || null, setItem: (id, value) => { hold[id] = value; }, removeItem: id => { delete hold[id]; } },
        window: { KM: { DB: {
            getShipmentDispatchStatus: async () => { reads++; const proof = proofs.shift(); if (proof instanceof Error) throw proof; return proof; },
            adaptShipmentWorkspace: data => data,
            confirmShipmentAndDispatch: () => { writes++; }, retryDocumentGeneration: () => { writes++; }
        }, api: { getWorkspace: async () => ({ success: true, data: { shipments: [{ shipmentId: 'S', status: 'shipped', documentGenerationStatus: 'READY', documents: [{ status: 'READY' }, { status: 'READY' }] }] } }) } } },
        _shEsc: x => x, _shNote_: (_sid, text) => notes.push(text), _shEnvId15c_: () => 'env:fixture', _shScopeId15c_: () => 'fixture',
        _shLoadAndRender: async () => { renders++; },
        _shCloseConfirmModal: () => c._shStopDispatchWatch14_(),
        _shConfirmSaved_: {}, shViewShipmentDocuments() {}
    });
    vm.runInContext(parts(fs.readFileSync('assets/js/pages/shipping-history.js', 'utf8'),
        ['_shDispatchHeld14_', '_shDispatchHold14_', '_shDispatchUnknown_', '_shStopDispatchWatch14_', '_shWatchDispatch14_', '_shDispatchWatchCurrent14_'],
        ['SH_DISPATCH_HOLD14_', 'SH_DISPATCHED_STATUSES_R71_']), c);
    return { c, status, nodes, go, timers, notes, reads: () => reads, writes: () => writes, renders: () => renders,
        check: () => c._shDispatchUnknown_('S', null, go, cancel, status),
        tick: async () => { const entry = timers.entries().next().value; assert(entry, 'one follow-up read must be scheduled'); timers.delete(entry[0]); now += entry[1].ms; await entry[1].fn(); },
        advance: ms => { now += ms; } };
}
const pending = () => ({ success: true, proof_version: 'DISPATCH-STATUS-V1', shipment_id: 'S', read_only: true, writes_performed: 0,
    state: 'IN_PROGRESS', reason: 'SOURCE_WRITE_IN_PROGRESS', pending_writes: [] });
const committed = () => ({ ...pending(), state: 'DISPATCHED', reason: 'DISPATCH_VERIFIED' });

test('a slow completed dispatch is reconciled automatically and only exposes document navigation', async () => {
    const h = world([pending(), committed()]);
    await h.check();
    assert.equal(h.reads(), 1); assert.equal(h.timers.size, 1); assert.equal(h.go.disabled, true);
    await h.tick();
    assert.equal(h.reads(), 2); assert.equal(h.writes(), 0); assert.equal(h.timers.size, 0);
    assert.match(h.status.innerHTML, /Dispatch recorded.*2 ready/);
    assert.equal(h.nodes['sh-confirm-go'].textContent, 'View Documents');
    assert.equal(h.c._shDispatchHeld14_('S'), false);
});
test('twenty follow-up reads are bounded and never clear a pending dispatch or resend it', async () => {
    const h = world(Array.from({ length: 22 }, pending)); await h.check();
    for (let i = 0; i < 20; i++) await h.tick();
    assert.equal(h.timers.size, 0); assert.equal(h.reads(), 21); assert.equal(h.writes(), 0);
    assert.equal(h.c._shDispatchHeld14_('S'), true); assert.match(h.status.textContent, /Check status/);
});
test('elapsed time only stops polling; it never proves a dispatch finished', async () => {
    const h = world([pending()]); await h.check(); h.advance(360001); await h.tick();
    assert.equal(h.reads(), 1); assert.equal(h.writes(), 0); assert.equal(h.c._shDispatchHeld14_('S'), true);
});
test('closing the dialog cancels its follow-up without clearing the persisted hold', async () => {
    const h = world([pending()]); await h.check(); h.c._shStopDispatchWatch14_();
    assert.equal(h.timers.size, 0); assert.equal(h.c._shDispatchHeld14_('S'), true);
});
test('changing environment stops follow-up reads without clearing another environment hold', async () => {
    const h = world([pending()]); await h.check(); h.c._shEnvId15c_ = () => 'env:other'; await h.tick();
    assert.equal(h.reads(), 1); assert.equal(h.timers.size, 0); assert.equal(h.c._shDispatchHeld14_('S'), true);
});
test('an unknown environment never starts automatic status checks', async () => {
    const h = world([pending()]); h.c._shEnvId15c_ = () => 'env:unknown'; await h.check();
    assert.equal(h.timers.size, 0); assert.equal(h.reads(), 1); assert.equal(h.c._shDispatchHeld14_('S'), true);
});
test('a late first status answer after unmount cannot start a new watcher', async () => {
    let resolve; const answer = new Promise(r => { resolve = r; }); const h = world([answer]);
    const read = h.check(); await Promise.resolve(); h.c._shStopDispatchWatch14_(); resolve(pending()); await read;
    assert.equal(h.timers.size, 0); assert.equal(h.c._shDispatchHeld14_('S'), true); assert.equal(h.writes(), 0);
});
for (const mode of ['wrong-id', 'unknown', 'network', 'malformed']) test(mode + ' stops automatic checks and keeps the hold', async () => {
    let proof = committed();
    if (mode === 'wrong-id') proof.shipment_id = 'OTHER';
    if (mode === 'unknown') proof.state = 'UNKNOWN';
    if (mode === 'network') proof = Error('offline');
    if (mode === 'malformed') proof.writes_performed = 1;
    const h = world([pending(), proof]); await h.check(); await h.tick();
    assert.equal(h.timers.size, 0); assert.equal(h.writes(), 0); assert.equal(h.c._shDispatchHeld14_('S'), true);
});
test('a late follow-up answer cannot update a closed or replacement dialog', async () => {
    let resolve; const answer = new Promise(r => { resolve = r; });
    const h = world([pending(), answer]); await h.check();
    const read = h.tick(); await Promise.resolve();
    h.c._shStopDispatchWatch14_(); h.status.isConnected = false;
    h.nodes['sh-confirm-status'] = { isConnected: true, textContent: 'NEW SHIPMENT' };
    resolve(committed()); await read;
    assert.equal(h.c._shDispatchHeld14_('S'), true); assert.equal(h.renders(), 0);
    assert.equal(h.nodes['sh-confirm-status'].textContent, 'NEW SHIPMENT'); assert.equal(h.writes(), 0);
});
