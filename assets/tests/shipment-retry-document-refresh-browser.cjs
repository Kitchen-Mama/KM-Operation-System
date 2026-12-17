'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const runtime = process.env.KM_NODE_MODULES;
const { chromium } = require(require.resolve('playwright', { paths: runtime ? [runtime] : [process.cwd()] }));
const read = f => fs.readFileSync(path.resolve(__dirname, '../..', f), 'utf8');
let checks = 0;
function check(label, value) { assert(value, label); checks++; console.log('PASS ' + label); }
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage();
        const requests = [], errors = [];
        await page.route('**/*', r => { requests.push(r.request().url()); return r.abort(); });
        page.on('pageerror', e => errors.push(e.message));
        await page.setContent('<div id="shippingPlanCards"></div><div class="history-card" id="sh-card-S"><input value="unsaved"><div class="sh-doc-panel"></div></div>');
        await page.addScriptTag({ content: read('assets/js/pages/shipping-plan.js') });
        await page.addScriptTag({ content: read('assets/js/pages/shipping-history.js') });
        await page.evaluate(() => {
            window.alert = () => {};
            window.calls = 0; window.reads = 0; window.gate = true;
            _spContractOk_ = () => gate;
            _spContractMsg_ = () => 'Deployment mismatch';
            _spRcForget_ = () => {};
            window.plan = { shippingPlanId: 'P', status: 'approved', country: 'US', marketplace: 'Fixture', raw: {} };
            window.paint = () => { _spRenderDbSection('shippingPlanCards', [plan], 'approved', {}, '', null); _spReholdBusy_(); };
            _spReadbackAfterWrite_ = () => { reads++; paint(); return new Promise(r => { window.finishRead = r; }); };
            window.start = () => {
                window.work = _spRunCommand_('P:retryshipment', () => { calls++; return new Promise(r => { window.finishWrite = r; }); }, { planId: 'P', failPrefix: 'Retry failed' });
            };
            window.KM = { DB: {} };
            paint();
        });
        await page.evaluate(() => { start(); });
        await page.evaluate(() => { finishWrite({ success: true }); });
        await page.waitForFunction(() => typeof finishRead === 'function');
        check('retry remains disabled throughout authoritative readback', !(await page.locator('[data-sp-retry]').isEnabled()));
        const duplicate = await page.evaluate(() => _spRunCommand_('P:retryshipment', () => { calls++; }, {}));
        check('double click never invokes another command', duplicate.error.code === 'IN_FLIGHT' && await page.evaluate(() => calls === 1));
        await page.evaluate(async () => { finishRead({ readbackFailed: false }); await work; });
        check('readback repaint releases stale retry-disabled state', await page.locator('[data-sp-retry]').isEnabled());
        check('stale retry-running banner is cleared', !/retry is already running/.test(await page.locator('#shippingPlanCards').innerText()));
        check('completion performs one readback, not another network refresh', await page.evaluate(() => reads === 1 && calls === 1));

        await page.evaluate(() => { start(); });
        await page.evaluate(() => { finishWrite({ success: false, error: { code: 'HTTP_TRANSPORT_ERROR', message: 'Unknown' } }); });
        await page.waitForFunction(() => reads === 2);
        await page.evaluate(async () => { finishRead({ readbackFailed: true }); await work; });
        check('unknown result plus failed readback never enables retry', !(await page.locator('[data-sp-retry]').isEnabled()));
        check('readback-required explanation replaces stale running explanation', /Reload the plans/.test(await page.locator('.sp-recovery-blocker').innerText()));

        await page.evaluate(() => { _spReadbackBlocked_ = false; paint(); start(); });
        await page.evaluate(() => { finishWrite({ success: true }); });
        await page.waitForFunction(() => reads === 3);
        await page.evaluate(async () => { gate = false; finishRead({ readbackFailed: false }); await work; });
        check('deployment gate remains disabled after hold release', !(await page.locator('[data-sp-retry]').isEnabled()));
        check('deployment gate reason remains visible', /Deployment mismatch/.test(await page.locator('.sp-recovery-blocker').innerText()));

        await page.evaluate(() => { gate = true; paint(); start(); });
        await page.evaluate(() => { finishWrite({ success: true }); });
        await page.waitForFunction(() => reads === 4);
        await page.evaluate(async () => { document.getElementById('shippingPlanCards').innerHTML = ''; finishRead({ readbackFailed: false }); await work; });
        check('transferred plan is not recreated during hold release', await page.locator('[data-sp-retry]').count() === 0);

        await page.evaluate(() => {
            _shReadModel = { shipments: [{ shipmentId: 'S', documents: [], documentGenerationStatus: 'READY' }] };
            window.docReads = 0;
            KM.DB.listEntityDocuments = (type, id) => { docReads++; if (type !== 'shipment' || id !== 'S') throw Error('Wrong target'); return new Promise(r => { window.finishDocs = r; }); };
            window.docWork = shRefreshShipmentDocumentMetadata('S');
            window.docTwin = shRefreshShipmentDocumentMetadata('S');
        });
        await page.waitForFunction(() => typeof finishDocs === 'function');
        check('concurrent status checks share one read-only request', await page.evaluate(() => docReads === 1 && docWork === docTwin));
        await page.evaluate(async () => {
            finishDocs({ success: true, related_entity_type: 'shipment', related_entity_id: 'S', status: 'GENERATING', documents: [{ document_label: 'Shipment Detail', status: 'READY' }], can_retry: false });
            await docWork;
        });
        check('partial files do not override authoritative GENERATING status', await page.locator('.sh-doc-panel').getAttribute('data-doc-state') === 'GENERATING');
        check('partial generation exposes no document retry', await page.locator('.sh-doc-retry').count() === 0);
        check('document check preserves unsaved execution fields', await page.locator('.history-card input').inputValue() === 'unsaved');
        await page.evaluate(() => { window.docWork = shRefreshShipmentDocumentMetadata('S'); });
        await page.waitForFunction(() => docReads === 2);
        await page.evaluate(async () => {
            finishDocs({ success: true, related_entity_type: 'shipment', related_entity_id: 'S', status: 'READY', documents: [{ document_label: 'Shipment Detail', status: 'READY' }, { document_label: 'Carrier Booking', status: 'READY' }], can_retry: false });
            await docWork;
        });
        check('completed read displays both detail and carrier documents', await page.locator('.sh-doc-row').count() === 2 && /Carrier Booking/.test(await page.locator('.sh-doc-panel').innerText()));
        check('completed status updates the in-memory shipment projection', await page.evaluate(() => _shFindShipment_('S').documents.length === 2 && _shFindShipment_('S').documentGenerationStatus === 'READY'));
        await page.evaluate(() => { window.docWork = shRefreshShipmentDocumentMetadata('S'); });
        await page.waitForFunction(() => docReads === 3);
        check('wrong-entity response is rejected without replacing files', await page.evaluate(async () => {
            finishDocs({ success: true, related_entity_type: 'shipment', related_entity_id: 'OTHER', status: 'READY', documents: [] });
            try { await docWork; return false; } catch (_) { return _shFindShipment_('S').documents.length === 2; }
        }));
        check('failed read releases dedup guard', await page.evaluate(() => !SH_DOC_READ_.S));
        check('no external network requests or browser exceptions', requests.length === 0 && errors.length === 0);
        console.log('SHIPMENT_RETRY_DOCUMENT_REFRESH_PASS ' + checks + ' offline checks; live writes=0');
    } finally { await browser.close(); }
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
