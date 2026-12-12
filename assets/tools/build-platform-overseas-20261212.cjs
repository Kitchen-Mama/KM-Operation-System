'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/', release = 'platform-overseas-20261212-v1';
const parent = '81b6dbe2dd123464292021209da6ab9fc61558bf3de4e206f06e8e7b14d860df';
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n?/g, '\n');
const write = (f, s) => fs.writeFileSync(path.join(root, f), s);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const stamps = [
  ['42_api_v1_recommendation_workspace.gs', 'RECO_WS_BUILD_VERSION_'],
  ['43_api_v1_gap_materialization.gs', 'GAP_MAT_BUILD_VERSION_'],
  ['46_api_v1_gap_materialization_job.gs', 'GAP_JOB_BUILD_VERSION_']
];
// Synchronize build identity only; authorization and schema contracts stay unchanged.
for (const [file, symbol] of stamps) {
  const source = read(gs + file), match = new RegExp('var ' + symbol + ' = ["\x27]([^"\x27]+)["\x27]').exec(source);
  assert(match, symbol);
  if (match[1].endsWith('-PLATFORM3PL1')) continue;
  const updated = match[1] + '-PLATFORM3PL1';
  write(gs + file, source.replaceAll(match[1], updated));
  for (const pin of ['01_router.gs', '63_api_v1_system_health.gs']) {
    const contents = read(gs + pin); assert(contents.includes(match[1]), pin + ':' + symbol);
    write(gs + pin, contents.replaceAll(match[1], updated));
  }
}
write(gs + stamps[0][0], read(gs + stamps[0][0]).replace("RECO_WS_HANDLER_VERSION_ = 'monthly-warehouse-allocation-20261212'", "RECO_WS_HANDLER_VERSION_ = 'platform-overseas-20261212'"));
const router = {}; vm.runInNewContext(read(gs + '01_router.gs'), router);
const profile = { ...router.RTR_PRODUCTION_PROFILE_ }; delete profile.policy_sha256;
const hash = sha(JSON.stringify(profile)), previous = router.RTR_PRODUCTION_PROFILE_.policy_sha256;
assert(previous === parent || previous === hash, 'unexpected source policy');
for (const file of [gs + '01_router.gs', 'production-config.js']) write(file, read(file).replaceAll(previous, hash));
let guard = read('production-guard.js');
if (!guard.includes('var prePlatformOverseasPolicy')) {
  guard = guard.replace('var preMonthlyWarehousePolicy', "var prePlatformOverseasPolicy = '" + parent + "';\n    var preMonthlyWarehousePolicy");
  guard = guard.replace('p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preMonthlyWarehousePolicy', 'p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== prePlatformOverseasPolicy && p.policy_sha256 !== preMonthlyWarehousePolicy');
  guard = guard.replace('(G.identity.policy_sha256 === preMonthlyWarehousePolicy ||', '(G.identity.policy_sha256 === prePlatformOverseasPolicy || G.identity.policy_sha256 === preMonthlyWarehousePolicy ||');
}
write('production-guard.js', guard);
const policyFile = 'assets/specs/active/po-main-release-policy.json', policy = JSON.parse(read(policyFile));
policy.policy_sha256 = hash;
policy.platform_overseas_release = { release, parent_policy_sha256: parent, allowed_added: [], reads_added: [], schema_changes: [],
  platform_reserve: 'SEPARATE_FROM_FBA_SELLABLE', procurement_display: 'SITE_PLUS_DISPATCHED_INCOMING_PLUS_PHYSICAL_OVERSEAS',
  skipped_missing_future_year_scopes: ['ResUS/US/Walmart', 'KM/US/Target'], frozen_calculation_month: true };
write(policyFile, JSON.stringify(policy, null, 2) + '\n');
const files = ['01_router.gs', ...stamps.map(x => x[0]), '63_api_v1_system_health.gs'];
const out = path.join(root, 'output/platform-overseas-20261212/GS-UPDATE'), hashes = {}; fs.mkdirSync(out, { recursive: true });
for (const file of files) { const source = read(gs + file); new vm.Script(source, { filename: file }); hashes[file] = sha(source); fs.writeFileSync(path.join(out, file), source); }
const fixtureFile = 'assets/tests/fixtures/shipment-progress-20261210.json', fixture = JSON.parse(read(fixtureFile)); fixture.release = release;
for (const file of files) if (Object.hasOwn(fixture.normalized_sha256, file)) fixture.normalized_sha256[file] = hashes[file];
write(fixtureFile, JSON.stringify(fixture, null, 2) + '\n');
fs.copyFileSync(path.join(root, 'docs/handoffs/PLATFORM_OVERSEAS_20261212.md'), path.join(out, 'INSTALL.md'));
fs.writeFileSync(path.join(out, 'MANIFEST.json'), JSON.stringify({ release, delta_from_monthly_warehouse_allocation: files, policy_sha256: hash,
  normalized_lf_sha256: hashes, bundle_rebuild_required: false, cloud_deployed_by_agent: false, business_operations_run: 0 }, null, 2) + '\n');
console.log(JSON.stringify({ out, files, policy_sha256: hash }));
