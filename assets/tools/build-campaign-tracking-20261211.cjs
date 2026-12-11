'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',version='campaign-tracking-20261211-v1';
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const put=(p,s)=>fs.writeFileSync(path.join(root,p),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
if(process.argv.includes('--prepare')){
 let g=read('production-guard.js');
 assert(g.includes('var preCampaignUiPolicy ='));
 g=g.replace('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preCampaignUiPolicy &&');
 g=g.replaceAll('G.identity.policy_sha256 === preListingFcPolicy','G.identity.policy_sha256 === preListingFcPolicy || G.identity.policy_sha256 === preCampaignUiPolicy');put('production-guard.js',g);
 const paths={
  'index.html':['production-config.js','production-guard.js','assets/js/app.js','assets/css/pages/campaign-overview.css','assets/js/core/campaign-builder.js','assets/js/pages/campaign-risk.js'],
  'assets/js/app.js':['assets/js/pages/campaign-overview.js','assets/html/pages/campaign-overview.html','assets/js/pages/global-logistics-map.js'],
  'assets/js/pages/campaign-risk.js':['assets/html/pages/campaign-risk.html'],
  'assets/js/pages/campaign-overview.js':['assets/html/pages/campaign-overview.html']
 };
 for(const [file,assets]of Object.entries(paths)){let s=read(file);for(const a of assets){const re=new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\?v=[^\"\x27]+','g');assert(re.test(s),file+':'+a);s=s.replace(re,a+'?v='+version);}put(file,s);}
 console.log('PREPARED '+version);
}else{
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const p={...c.RTR_PRODUCTION_PROFILE_};delete p.policy_sha256;assert.equal(sha(JSON.stringify(p)),c.RTR_PRODUCTION_PROFILE_.policy_sha256);
 const files=['01_router.gs','20_campaign_write_handlers.gs','63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs'],out=path.join(root,'output/planning-campaign-tracking-20261211/GS-UPDATE');fs.mkdirSync(out,{recursive:true});
 const hashes={};for(const n of files){const s=read(gs+n);new vm.Script(s);fs.writeFileSync(path.join(out,n),s);hashes[n]=sha(s);}
 fs.copyFileSync(path.join(root,'docs/handoffs/PLANNING_CAMPAIGN_TRACKING_20261211.md'),path.join(out,'INSTALL.md'));
 fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:version,parent:'LIVE-20261211-V10',files,sha256:hashes,policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256,cloud_deployed_by_agent:false,business_writes:0},null,2)+'\n');
 const f='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(f));fixture.release=version;for(const n of files)if(Object.hasOwn(fixture.normalized_sha256,n))fixture.normalized_sha256[n]=sha(read(gs+n));put(f,JSON.stringify(fixture,null,2)+'\n');
 console.log(JSON.stringify({out,files,policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256}));
}
