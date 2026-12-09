'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, plain, sha, shape, parser, loadBundle, builder } = require('./po-main-core-helpers.cjs');

test('core bundle exposes actual merged quantity, timing, status and ledger owners', () => {
    const ctx = loadBundle();
    for (const [owner, method] of [['KMCALC', 'planMergedProduction'], ['KMCALC', 'classifyProductionTiming'],
        ['KMDR', 'classifyIncomingStatus'], ['KMSF', 'classifyShipmentStatus'], ['KMREC', 'readProductionLedger'],
        ['KMXCO', 'releaseCrossCompanyFactorySurplus']]) assert.equal(typeof ctx[owner][method], 'function', owner + '.' + method);
    assert.equal(ctx.KMREC.ORDER_TOTAL_AUTHORITY, 'SUM_T1_T3_PRODUCTION_BATCH');
});

test('published bundle executable AST equals the canonical build; hash/manifest are derived', () => {
    const build = builder(), sources = {};
    for (const name of build.MODULE_ORDER) sources[name] = read('assets/js/core/' + name + '.js');
    const generated = build.buildBundleFromSources(sources);
    const parse = code => parser().parse(code, { ecmaVersion: 'latest' });
    const published = read('assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs');
    assert.equal(shape(parse(published)), shape(parse(generated.code)));
    const ctx = loadBundle();
    assert.equal(ctx.KM_BUNDLE_CONTENT_HASH_, generated.hash);
    assert.deepEqual(plain(ctx.KM_BUNDLE_INFO.modules), plain(generated.manifest));
    for (const module of generated.manifest) assert.equal(module.sha256, sha(sources[module.module]));
    assert.deepEqual(generated, build.buildBundleFromSources(sources), 'Build must be deterministic');
});

test('build spec preserves existing globals and registers one KMXCO without collisions', () => {
    const build = builder(), globals = build.GLOBALS.map(item => item[0]);
    assert.equal(new Set(globals).size, globals.length);
    for (const name of ['KMCID', 'KMPACK', 'KMFSA', 'KMFSG', 'KMARC', 'KMDWA', 'KMREC', 'KMXCO']) assert.ok(globals.includes(name));
    assert.equal(build.MODULE_ORDER.filter(name => name === 'supply-planning-factory-xco-final').length, 1);
    const ctx = loadBundle();
    assert.equal(ctx.KMCID.canonicalCountryCode('UK'), 'GB');
    assert.ok(ctx.KMCID.planningSetMembers('EU').length > 1);
    assert.equal(typeof ctx.KMFSG.evaluateAiGuard, 'function');
});

test('GS build identities are unique production release versions, with no sandbox auto-scope port', () => {
    const ws = read('assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs');
    const job = read('assets/specs/active/apps-script/46_api_v1_gap_materialization_job.gs');
    assert.match(ws, /RECO_WS_BUILD_VERSION_\s*=\s*['"][^'"]+PO-MAIN-20261209['"]/);
    assert.match(job, /GAP_JOB_BUILD_VERSION_\s*=\s*'PO-MAIN-20261209-R13-CHECKED-STATE'/);
    assert.doesNotMatch(ws, /recoWsAutoWarehouseScopeEnabled_|kmSandboxConnectedPolicy_/);
    assert.match(job, /GAP_JOB_LEASE_MS_ = 480000/);
});
