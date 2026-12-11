'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), release = 'new-only-planning-20261211-v1', gs = 'assets/specs/active/apps-script/';
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const router = {}, frontend = { window: {} }, health = {};
vm.runInNewContext(read(gs + '01_router.gs'), router);
vm.runInNewContext(read('production-config.js'), frontend);
vm.runInNewContext(read(gs + '63_api_v1_system_health.gs'), health);
const profile = { ...router.RTR_PRODUCTION_PROFILE_ }; delete profile.policy_sha256;
assert.equal(sha(JSON.stringify(profile)), router.RTR_PRODUCTION_PROFILE_.policy_sha256);
assert.equal(frontend.window.KM_PRODUCTION_CONFIG_.policy_sha256, router.RTR_PRODUCTION_PROFILE_.policy_sha256);
const files = ['01_router.gs', '20_campaign_write_handlers.gs', '24_recommendation_orchestrator.gs',
 '42_api_v1_recommendation_workspace.gs', '43_api_v1_gap_materialization.gs', '48_api_v1_request_order_draft_job.gs',
 '63_api_v1_system_health.gs', '90_generated_supply_planning_bundle.gs'];
const delta = ['01_router.gs', '42_api_v1_recommendation_workspace.gs', '43_api_v1_gap_materialization.gs', '63_api_v1_system_health.gs'];
const out = path.join(root, 'output/new-only-planning-20261211/GS-UPDATE'), hashes = {};
fs.mkdirSync(out, { recursive: true });
for (const file of files) {
 const text = read(gs + file); new vm.Script(text, { filename: file });
 fs.writeFileSync(path.join(out, file), text); hashes[file] = sha(text);
}
fs.copyFileSync(path.join(root, 'docs/handoffs/NEW_ONLY_PLANNING_20261211.md'), path.join(out, 'INSTALL.md'));
fs.writeFileSync(path.join(out, 'MANIFEST.json'), JSON.stringify({ release, files, delta_from_order_ai_quantity_v2: delta,
 policy_sha256: router.RTR_PRODUCTION_PROFILE_.policy_sha256, normalized_lf_sha256: hashes,
 bundle_rebuild_required: false, business_writes: 0, cloud_deployed_by_agent: false }, null, 2) + '\n');
const fixturePath = path.join(root, 'assets/tests/fixtures/shipment-progress-20261210.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')); fixture.release = release;
for (const file of delta) if (Object.hasOwn(fixture.normalized_sha256, file)) fixture.normalized_sha256[file] = hashes[file];
fixture.security_policy_unchanged = false;
fs.writeFileSync(fixturePath, JSON.stringify(fixture, null, 2) + '\n');
console.log(JSON.stringify({ out, files, delta, policy_sha256: router.RTR_PRODUCTION_PROFILE_.policy_sha256 }));
