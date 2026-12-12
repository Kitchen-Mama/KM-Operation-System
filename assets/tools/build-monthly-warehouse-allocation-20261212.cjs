'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/', release = 'monthly-warehouse-allocation-20261212-v1';
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n?/g, '\n');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const router = {};vm.runInNewContext(read(gs+'01_router.gs'),router);
const profile = {...router.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
const hash = sha(JSON.stringify(profile)), previous = router.RTR_PRODUCTION_PROFILE_.policy_sha256;
// Mechanical policy metadata synchronization; the action and authentication contracts do not change.
for(const file of [gs+'01_router.gs','production-config.js']) {
  const source = read(file);assert(source.includes(previous)||source.includes(hash),file);
  fs.writeFileSync(path.join(root,file),source.replaceAll(previous,hash));
}
const guardFile='production-guard.js';let guard=read(guardFile);
guard=guard.replace('p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== prePoTimingPolicy',
  'p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preMonthlyWarehousePolicy && p.policy_sha256 !== prePoTimingPolicy');
guard=guard.replace('(G.identity.policy_sha256 === prePoTimingPolicy ||',
  '(G.identity.policy_sha256 === preMonthlyWarehousePolicy || G.identity.policy_sha256 === prePoTimingPolicy ||');
fs.writeFileSync(path.join(root,guardFile),guard);
const frontend={window:{}};vm.runInNewContext(read('production-config.js'),frontend);
assert.equal(frontend.window.KM_PRODUCTION_CONFIG_.policy_sha256,hash);
const policyFile='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(policyFile));
policy.policy_sha256=hash;
policy.monthly_warehouse_release={release,parent_policy_sha256:'94ae91bcf9074cd7bba7de7bb7e0f8493993b3bba2173efead76ef4cd2bb0a80',
  allowed_added:[],reads_added:[],schema_changes:[],stock_allocation:'STOCK_18D_THEN_FC',monthly_projection_unchanged:true};
fs.writeFileSync(path.join(root,policyFile),JSON.stringify(policy,null,2)+'\n');
const files=['01_router.gs','42_api_v1_recommendation_workspace.gs','63_api_v1_system_health.gs'];
const out=path.join(root,'output/monthly-warehouse-allocation-20261212/GS-UPDATE'),hashes={};fs.mkdirSync(out,{recursive:true});
for(const file of files){const source=read(gs+file);new vm.Script(source,{filename:file});hashes[file]=sha(source);fs.writeFileSync(path.join(out,file),source);}
const fixturePath=path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json');
const fixture=JSON.parse(fs.readFileSync(fixturePath,'utf8'));fixture.release=release;
for(const file of files) if(Object.hasOwn(fixture.normalized_sha256,file)) fixture.normalized_sha256[file]=hashes[file];
fs.writeFileSync(fixturePath,JSON.stringify(fixture,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/MONTHLY_WAREHOUSE_ALLOCATION_20261212.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release,delta_from_po_ongoing_timing:files,policy_sha256:hash,normalized_lf_sha256:hashes,
  bundle_rebuild_required:false,business_writes:0,cloud_deployed_by_agent:false},null,2)+'\n');
console.log(JSON.stringify({out,files,policy_sha256:hash}));
