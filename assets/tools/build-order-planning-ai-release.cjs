'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/';
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const put = (rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const parent = 'a258fd47865482ba1a197a759ed3bd4d9012c7e1d32ca6eedad219f518c5b7a5';
const additions = ['requestOrderDraft.job.cancel','requestOrderDraft.job.continue','requestOrderDraft.job.start','requestOrderDraft.job.status'];
const declaration = /var RTR_PRODUCTION_PROFILE_ = (\{[\s\S]*?\n\});/;
const router = read(gs + '01_router.gs'), prior = JSON.parse(declaration.exec(router)[1]);
assert(prior.policy_sha256 === parent || prior.order_planning_ai_plan_enabled === true, 'UNREVIEWED_POLICY_PARENT');
const profile = JSON.parse(JSON.stringify(prior));
profile.order_planning_ai_plan_enabled = true;
profile.allowed = [...new Set([...profile.allowed, ...additions])].sort();
profile.reads = [...new Set([...profile.reads, 'requestOrderDraft.job.status'])].sort();
profile.blocked = profile.blocked.filter(a => !additions.includes(a));
assert(!profile.allowed.includes('weeklyAiPlan.generate'));
assert(!profile.allowed.includes('requestOrderDraft.generateFromGap'));
assert.equal(profile.ai_plan_enabled, false);
const jobStamp = {symbol:'REQ_DRAFT_JOB_BUILD_VERSION_', expected:'ORDER-AI-20261210-V1', optional:false};
profile.module_stamps = profile.module_stamps.filter(s => s.symbol !== jobStamp.symbol).concat(jobStamp);
delete profile.policy_sha256;
profile.policy_sha256 = sha(JSON.stringify(profile));
const updatedRouter = router.replace(declaration, 'var RTR_PRODUCTION_PROFILE_ = ' + JSON.stringify(profile, null, 2) + ';');
const health = read(gs + '63_api_v1_system_health.gs');
const healthPattern = /var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/;
const stamps = JSON.parse(healthPattern.exec(health)[1]).filter(s => s.symbol !== jobStamp.symbol);
stamps.push({file:'48_api_v1_request_order_draft_job.gs', ...jobStamp, owns:'Bounded Order Planning draft job only; no Submit, approval, PO send or Shipment generation.'});
const updatedHealth = health.replace(healthPattern, 'var SYS_MODULE_BUILD_STAMPS_ = ' + JSON.stringify(stamps, null, 2) + ';');
const configContext = {window:{}}; vm.runInNewContext(read('production-config.js'), configContext);
const client = JSON.parse(JSON.stringify(configContext.window.KM_PRODUCTION_CONFIG_));
for (const key of ['allowed','reads','policy_sha256','order_planning_ai_plan_enabled']) client[key] = profile[key];
delete client.blocked;
const clientSource = read('production-config.js');
const updatedClient = clientSource.replace(/var c = \{[\s\S]*?\n\};/, 'var c = ' + JSON.stringify(client, null, 2) + ';');
assert(updatedClient.includes('"order_planning_ai_plan_enabled": true'));
// Validate every mandatory module and both manifests before producing any owner file.
const context = {}; vm.runInNewContext(updatedRouter, context); vm.runInNewContext(updatedHealth, context);
for (const file of fs.readdirSync(path.join(root, gs)).filter(n => n.endsWith('.gs'))) {
  const source = file === '01_router.gs' ? updatedRouter : file === '63_api_v1_system_health.gs' ? updatedHealth : read(gs + file);
  new vm.Script(source, {filename:file});
  for (const stamp of profile.module_stamps) {
    const match = new RegExp('(?:var|const|let)\\s+' + stamp.symbol + '\\s*=\\s*[\x27\x22]([^\x27\x22]+)').exec(source);
    if (match) context[stamp.symbol] = match[1];
  }
}
// Some unchanged deployed-only owners have no source mirror here. Do not invent their versions.
const shippedSymbols = ['RTR_BUILD_VERSION_','PROC_BUILD_VERSION_','RECO_WS_BUILD_VERSION_','GAP_MAT_BUILD_VERSION_',
  'GAP_JOB_BUILD_VERSION_','REQ_DRAFT_JOB_BUILD_VERSION_','APL_BUILD_VERSION_','SYS_BUILD_VERSION_','KM_BUNDLE_CONTENT_HASH_','PO_MAIN_INSTALL_BUILD_'];
for (const symbol of shippedSymbols) {
  const stamp = profile.module_stamps.find(s => s.symbol === symbol);
  assert(stamp && stamp.optional === false, 'MANDATORY: ' + symbol);
  assert.equal(context[stamp.symbol], stamp.expected, 'MODULE: ' + stamp.symbol);
  assert.equal(stamps.find(s => s.symbol === stamp.symbol)?.expected, stamp.expected, 'HEALTH: ' + stamp.symbol);
}
const record = JSON.parse(read('assets/specs/active/po-main-release-policy.json'));
record.policy_sha256 = profile.policy_sha256;
record.allowed_unchanged = false; record.reads_unchanged = false;
record.extension = {release:'ORDER-AI-20261210-V1', parent_policy_sha256:parent, allowed_added:additions, reads_added:['requestOrderDraft.job.status'],
  inventory_ai_generation_enabled:false, auto_submit:false, auto_approve:false, auto_send_po:false};
const output = 'output/order-planning-ai-20261210/GS-UPDATE';
const sources = {'01_router.gs':updatedRouter,'63_api_v1_system_health.gs':updatedHealth};
const names = ['01_router.gs','13_procurement_handlers.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs',
  '46_api_v1_gap_materialization_job.gs','48_api_v1_request_order_draft_job.gs','56_api_v1_ai_plan_first_layer.gs',
  '63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs','95_po_main_install.gs'];
const hashes = {};
for (const name of names) { const text = sources[name] || read(gs + name); put(output + '/' + name, text); hashes[name] = sha(text.replace(/\r\n/g,'\n')); }
put(output + '/MANIFEST.json', JSON.stringify({release:'ORDER-AI-20261210-V1',policy_sha256:profile.policy_sha256,files:hashes,
  required_updates:['01_router.gs','48_api_v1_request_order_draft_job.gs','63_api_v1_system_health.gs'],
  business_writes:0,deployed_by_agent:false,triggers_changed:false,required_demand_headers:['t1_demand_qty','t2_demand_qty','t3_demand_qty','t4_demand_qty']},null,2)+'\n');
put(output + '/INSTALL.md', read('docs/handoffs/ORDER_PLANNING_AI_20261210.md'));
if (process.argv.includes('--apply')) {
  put(gs + '01_router.gs', updatedRouter); put(gs + '63_api_v1_system_health.gs', updatedHealth);
  put('production-config.js', updatedClient);
  put('assets/specs/active/po-main-release-policy.json', JSON.stringify(record,null,2)+'\n');
}
console.log(JSON.stringify({output,policy_sha256:profile.policy_sha256,source_updated:process.argv.includes('--apply')}));
