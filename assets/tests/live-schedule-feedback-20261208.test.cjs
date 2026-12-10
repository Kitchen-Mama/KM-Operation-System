'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const script = fs.readFileSync(path.join(root, 'assets/js/pages/automation-schedule.js'), 'utf8');
const key = 'shipmentConfirmScan';
const turn = () => new Promise(resolve => setImmediate(resolve));
function job(extra = {}) {
    return { key, label: 'Confirm Shipment', implemented: true, enabled: false, available: true,
        frequency: 'DAILY', hour: 18, minute: 0, triggerCount: 0, triggerActive: false, status: 'DISABLED', ...extra };
}
function setup(jobs = [job()], write = async () => ({ success: false })) {
    const nodes = {}, calls = [], cards = {};
    function node() { return { value: '', checked: false, disabled: false, innerHTML: '', textContent: '',
        hidden: false, style: {}, addEventListener() {} }; }
    for (const j of jobs) {
        const fields = {}; ['enabled', 'frequency', 'hour', 'minute', 'dayOfWeek', 'dayOfMonth'].forEach(k => {
            fields[k] = node(); fields[k].value = String(j[k] == null ? '' : j[k]);
        }); fields.enabled.checked = j.enabled;
        const save = node(), msg = node(); save.textContent = 'Save & Apply';
        cards[j.key] = { fields, save, msg,
            querySelector(selector) {
                const match = /data-field="([^"]+)"/.exec(selector);
                return match ? fields[match[1]] : (selector.includes('data-role="save"') ? save :
                    selector.includes('data-role="msg"') ? msg : node());
            }, querySelectorAll() { return [...Object.values(fields), save]; } };
    }
    const host = node(); host.querySelector = selector => cards[(/data-key="([^"]+)"/.exec(selector) || [])[1]] || null;
    nodes['auto-sched-cards'] = host; nodes['auto-sched-warnings'] = node();
    const window = { KM: { DB: { getAutomationSchedule: async () => ({ success: true, data: { jobs } }),
        updateAutomationSchedule: async payload => { calls.push(payload); return write(payload); } } } };
    vm.runInNewContext(script, { window, document: { getElementById: id => nodes[id] || null }, console: { warn() {} } });
    return { window, host, cards, calls, async load() { window.initAutomationSchedulePage(); await turn(); },
        async save(k = key) { window.automationSaveJob(k); await turn(); } };
}
test('load is read-only; automatic labels do not imply an extra manual Confirm step', async () => {
    const h = setup([job(), job({ key: 'shipmentDocumentGeneration', label: 'Shipment Documents', minute: 30 })]);
    await h.load(); assert.equal(h.calls.length, 0);
    assert.match(h.host.innerHTML, /Automatic Confirm Shipment/);
    assert.match(h.host.innerHTML, /Scheduled Shipment Documents/);
});
test('unavailable installation is explained and all controls refuse before any update', async () => {
    const h = setup([job({ available: false, unavailableReason: 'LIVE_CONFIRM_DISABLED' })]); await h.load();
    assert.match(h.host.innerHTML, /LIVE_CONFIRM_DISABLED/);
    assert.equal(h.cards[key].save.disabled, true);
    await h.save(); assert.equal(h.calls.length, 0); assert.match(h.cards[key].msg.textContent, /installation/);
});
test('unknown schedule is not displayed as Disabled or Trigger None; it is not writable', async () => {
    const h = setup([job({ status: 'UNKNOWN', enabled: null, triggerCount: null, available: false,
        unavailableReason: 'LIVE_SCHEDULE_READBACK_UNAVAILABLE' })]); await h.load();
    assert.match(h.host.innerHTML, />Unknown</); assert.match(h.host.innerHTML, /Trigger: Unknown/);
    assert.doesNotMatch(h.host.innerHTML, />Disabled</); assert.equal(h.cards[key].fields.enabled.indeterminate, true);
    await h.save(); assert.equal(h.calls.length, 0);
});
test('partial commit failure is not described as an unsuccessful activation or an invitation to retry', async () => {
    const h = setup([job()], async () => ({ success: false, errors: [{ code: 'LIVE_SCHEDULE_RECONCILIATION_REQUIRED',
        details: { configuration_saved: true } }] })); await h.load(); await h.save();
    assert.match(h.cards[key].msg.textContent, /Settings were saved/);
    assert.match(h.cards[key].msg.textContent, /Do not save again/); assert.equal(h.calls.length, 1);
});
for (const shape of ['error', 'errors', 'throw']) test('typed ' + shape + ' failure identifies the deployment issue without blind retry', async () => {
    const h = setup([job()], async () => {
        if (shape === 'throw') throw Object.assign(new Error('raw private server message'), { apiCode: 'PRODUCTION_ACTION_NOT_ENABLED' });
        return shape === 'errors' ? { success: false, errors: [{ code: 'PRODUCTION_ACTION_NOT_ENABLED' }] } :
            { success: false, error: { code: 'PRODUCTION_ACTION_NOT_ENABLED' } };
    }); await h.load(); await h.save();
    assert.equal(h.calls.length, 1); assert.match(h.cards[key].msg.textContent, /older Live configuration/);
    assert.match(h.cards[key].msg.textContent, /PRODUCTION_ACTION_NOT_ENABLED/);
    assert.equal(h.cards[key].save.disabled, false); assert.equal(h.cards[key].save.textContent, 'Save & Apply');
});
test('unknown error never displays raw private text or claims Nothing was saved', async () => {
    const h = setup([job()], async () => { throw new Error('https://private.example/token?secret=abc'); });
    await h.load(); await h.save();
    assert.match(h.cards[key].msg.textContent, /Check saved settings/);
    assert.doesNotMatch(h.cards[key].msg.textContent, /secret|private\.example|Nothing was/);
    assert.equal(h.calls.length, 1);
});
test('actual transport unknown-action contract code identifies the backend deployment', async () => {
    const h = setup([job()], async () => ({ success: false, error: { code: 'DEPLOYMENT_CONTRACT_MISMATCH' } }));
    await h.load(); await h.save(); assert.match(h.cards[key].msg.textContent, /Live backend/);
    assert.match(h.cards[key].msg.textContent, /DEPLOYMENT_CONTRACT_MISMATCH/); assert.equal(h.calls.length, 1);
});
for (const change of [{ jobs: [] }, { triggerCount: 0 }, { hour: 17 }, { available: false }]) {
    test('success envelope cannot claim applied without matching canonical job: ' + JSON.stringify(change), async () => {
        const h = setup([job()], async payload => ({ success: true, data: { jobs: change.jobs || [job({ ...payload.config, ...change })] } }));
        await h.load(); h.cards[key].fields.enabled.checked = true; await h.save();
        assert.equal(h.calls.length, 1); assert.match(h.cards[key].msg.textContent, /SCHEDULE_READBACK_UNCONFIRMED/);
        assert.doesNotMatch(h.cards[key].msg.textContent, /^Schedule updated/);
    });
}
test('verified schedule update renders authoritative status once; another click in flight is suppressed', async () => {
    let finish; const h = setup([job()], payload => new Promise(resolve => { finish = () => resolve({ success: true,
        data: { jobs: [job({ ...payload.config, triggerCount: 1, triggerActive: true, status: 'ENABLED' })] } }); }));
    await h.load(); h.cards[key].fields.enabled.checked = true;
    h.window.automationSaveJob(key); h.window.automationSaveJob(key); await turn();
    assert.equal(h.calls.length, 1); finish(); await turn();
    assert.match(h.cards[key].msg.textContent, /^Schedule updated/);
});
test('unrelated automation keys never become writable through the handler', async () => {
    const h = setup([job({ key: 'amazonImport' })]); await h.load(); await h.save('amazonImport');
    assert.equal(h.calls.length, 0); assert.equal(h.cards.amazonImport.save.disabled, true);
});
test('index loads the current shipment status page cache token', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.match(html, /automation-schedule\.js\?v=shipment-progress-20261210-v1/);
});
