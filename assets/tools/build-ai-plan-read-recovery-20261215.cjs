'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const put=(p,s)=>fs.writeFileSync(path.join(root,p),s);
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const stamps={RPO_BUILD_VERSION_:'AI-PLAN-READ-RECOVERY-20261215-24-V1',RECGEN_BUILD_VERSION_:'AI-PLAN-READ-RECOVERY-20261215-47-V1',REQ_DRAFT_JOB_BUILD_VERSION_:'AI-PLAN-READ-RECOVERY-20261215-48-V1'};
const pattern=/var RTR_PRODUCTION_PROFILE_ = (\{[\s\S]*?\n\});/;
const router=read(gs+'01_router.gs'),prior=JSON.parse(pattern.exec(router)[1]),profile=JSON.parse(JSON.stringify(prior));
for(const row of profile.module_stamps) if(stamps[row.symbol]) row.expected=stamps[row.symbol];
for(const key of Object.keys(prior).filter(k=>!['module_stamps','policy_sha256'].includes(k))) assert.deepEqual(profile[key],prior[key],key);
delete profile.policy_sha256;profile.policy_sha256=sha(JSON.stringify(profile));
let health=read(gs+'63_api_v1_system_health.gs');const hp=/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/;
const hm=JSON.parse(hp.exec(health)[1]);for(const row of hm)if(stamps[row.symbol])row.expected=stamps[row.symbol];
health=health.replace(hp,'var SYS_MODULE_BUILD_STAMPS_ = '+JSON.stringify(hm,null,2)+';');
const cc={window:{}};vm.runInNewContext(read('production-config.js'),cc);const client=JSON.parse(JSON.stringify(cc.window.KM_PRODUCTION_CONFIG_));client.policy_sha256=profile.policy_sha256;
const output={};output[gs+'01_router.gs']=router.replace(pattern,'var RTR_PRODUCTION_PROFILE_ = '+JSON.stringify(profile,null,2)+';');output[gs+'63_api_v1_system_health.gs']=health;
output['production-config.js']=read('production-config.js').replace(/var c = \{[\s\S]*?\n\};/,'var c = '+JSON.stringify(client,null,2)+';');
const record=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));
record.ai_plan_read_recovery={release:'ai-plan-read-recovery-20261215-v1',parent_policy_sha256:prior.policy_sha256,policy_sha256:profile.policy_sha256,allowed_added:[],reads_added:[],schema_changes:[],live_business_writes:0,pure_read_attempts:2,mutation_retries:0};
output['assets/specs/active/po-main-release-policy.json']=JSON.stringify(record,null,2)+'\n';
let index=read('index.html');
for(const [file,version] of [['production-config.js','ai-plan-read-recovery-20261215-v1'],['production-guard.js','ai-plan-read-recovery-20261215-v1'],['assets/js/pages/request-order.js','ai-plan-read-recovery-20261215-v1'],['assets/js/app.js','site-inventory-submit-return-20261215-v1']]){
  const escaped=file.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const re=new RegExp('('+escaped+'\\?v=)[^"\\s]+','g');assert.ok(re.test(index),file);re.lastIndex=0;index=index.replace(re,'$1'+version);
}
output['index.html']=index;
const app=read('assets/js/app.js');assert.ok(app.includes('inventory-replenishment.js?v=site-inventory-onway-destinations-20261215-v1'));
output['assets/js/app.js']=app.replace('inventory-replenishment.js?v=site-inventory-onway-destinations-20261215-v1','inventory-replenishment.js?v=site-inventory-submit-return-20261215-v1');
for(const [p,s] of Object.entries(output)){if(p.endsWith('.gs')||p.endsWith('.js'))new vm.Script(s,{filename:p});}
if(process.argv.includes('--apply'))for(const [p,s]of Object.entries(output))put(p,s);
console.log(JSON.stringify({policy:profile.policy_sha256,parent:prior.policy_sha256,files:Object.keys(output),applied:process.argv.includes('--apply')}));
