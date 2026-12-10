'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/';
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const put = (rel, text) => { const file = path.join(root, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const c = {}; vm.runInNewContext(read(gs + '01_router.gs'), c);
const profile = JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_)), prior = JSON.parse(JSON.stringify(profile));
const bundle = {}; vm.runInNewContext(read(gs + '90_generated_supply_planning_bundle.gs'), bundle);
const stamp = profile.module_stamps.find(m => m.symbol === 'KM_BUNDLE_CONTENT_HASH_');
assert(stamp); stamp.expected = bundle.KM_BUNDLE_CONTENT_HASH_;
const body = { ...profile }; delete body.policy_sha256; profile.policy_sha256 = sha(JSON.stringify(body));
assert.deepEqual(profile.allowed, prior.allowed); assert.deepEqual(profile.reads, prior.reads);
const router = read(gs + '01_router.gs');
const declaration = /var RTR_PRODUCTION_PROFILE_ = \{[\s\S]*?\n\};/;
assert(declaration.test(router)); put(gs + '01_router.gs', router.replace(declaration, 'var RTR_PRODUCTION_PROFILE_ = ' + JSON.stringify(profile, null, 2) + ';'));
const health = read(gs + '63_api_v1_system_health.gs');
const hashRow = /("symbol": "KM_BUNDLE_CONTENT_HASH_",\s*"expected": ")[a-f0-9]{64}(")/;
assert(hashRow.test(health)); put(gs + '63_api_v1_system_health.gs', health.replace(hashRow, '$1' + stamp.expected + '$2'));
const client = read('production-config.js'); assert(client.includes(prior.policy_sha256) || client.includes(profile.policy_sha256));
put('production-config.js', client.replace(prior.policy_sha256, profile.policy_sha256));
const record = JSON.parse(read('assets/specs/active/po-main-release-policy.json')); record.policy_sha256 = profile.policy_sha256;
put('assets/specs/active/po-main-release-policy.json', JSON.stringify(record, null, 2) + '\n');
const names = ['01_router.gs','13_procurement_handlers.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','46_api_v1_gap_materialization_job.gs',
  '56_api_v1_ai_plan_first_layer.gs','63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs','95_po_main_install.gs'];
const output = 'output/planning-repair-20261210/GS-UPDATE', hashes = {};
for (const name of names) { const text = read(gs + name); new vm.Script(text, { filename: name }); put(output + '/' + name, text); hashes[name] = sha(text); }
put(output + '/MANIFEST.json', JSON.stringify({ release: 'PLANNING-REPAIR-20261210', policy_sha256: profile.policy_sha256, files: hashes,
  deployed_by_agent: false, permissions_changed: false, business_writes: 0, required_headers: ['t1_demand_qty','t2_demand_qty','t3_demand_qty','t4_demand_qty'] }, null, 2) + '\n');
put(output + '/INSTALL.md', read('docs/handoffs/PLANNING_PO_REPAIR_20261210.md').replaceAll('../../assets/specs/active/apps-script/', './'));
console.log(JSON.stringify({ output, files: names, policy_sha256: profile.policy_sha256, bundle: stamp.expected }));
