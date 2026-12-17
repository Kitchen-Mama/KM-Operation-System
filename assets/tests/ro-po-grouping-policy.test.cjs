'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..'),base=process.env.BASE_MAIN_ROOT||root;
const read=p=>fs.readFileSync(path.join(fs.existsSync(path.join(root,p))?root:base,p),'utf8');
const w={};vm.runInNewContext(read('production-config.js'),{window:w});const config=JSON.parse(JSON.stringify(w.KM_PRODUCTION_CONFIG_));
const profile=JSON.parse(read('assets/specs/active/apps-script/01_router.gs').match(/var RTR_PRODUCTION_PROFILE_ = (\{[\s\S]*?^\});/m)[1]);
const previous='11a7964090060282958f1fece63751d69119764e5831bae803c554a714f32b9f',v402='62adde03be1e67348704ca1c2e20c4daf35d51461e5a8eb2662e41877372971a';
function harness(policy=config.policy_sha256,serverFlag=true,clientFlag=true,manualFlag=false,factoryFlag=false){
 const calls=[],gate={environment:config.environment,profile_id:config.profile_id,policy_sha256:policy,db_fp:config.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true,mixed_carton_numbering_enabled:true,request_po_grouping_enabled:serverFlag};
 const window={KM_PRODUCTION_CONFIG_:{...config,request_po_grouping_enabled:clientFlag},KM:{passwordAccess:{assertWriteAllowed(){}}},fetch:async(url,init)=>{calls.push(init);return {ok:true,json:async()=>({success:true,production_gate:gate})};}};
 gate.request_manual_sku_add_enabled=manualFlag;
 gate.request_factory_po_enabled=factoryFlag;
 vm.runInNewContext(read('production-guard.js'),{window,URL,location:{href:'https://example.test/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll(){return [];}}});
 return {calls,guard:window.KM_PRODUCTION_GUARD_,post:(action,fields={})=>window.fetch(config.endpoint,{method:'POST',body:JSON.stringify({action,...fields})})};
}
test('profile, client config, policy digest and module stamps agree; no permission/action added',()=>{
 const {policy_sha256,module_stamps,blocked,...publicProfile}=profile;
 assert.deepEqual(publicProfile,(({policy_sha256,...p})=>p)(config));
 const {policy_sha256:hash,...body}=profile;assert.equal(crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex'),hash);
 const health=JSON.parse(read('assets/specs/active/apps-script/63_api_v1_system_health.gs').match(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?^\]);/m)[1]);
 for(const [symbol,file] of [['PROC_BUILD_VERSION_','13_procurement_handlers.gs'],['SHIPMENT_BUILD_VERSION_','12_shipment_handlers.gs'],['RTR_BUILD_VERSION_','01_router.gs'],['SYS_BUILD_VERSION_','63_api_v1_system_health.gs']]) {
  const value=read('assets/specs/active/apps-script/'+file).match(new RegExp('var '+symbol+' = ["\']([^"\']+)["\'];'))[1];
  assert.equal(module_stamps.find(s=>s.symbol===symbol).expected,value);assert.equal(health.find(s=>s.symbol===symbol).expected,value);
 }
 const meta=JSON.parse(read('assets/specs/active/po-main-release-policy.json')).request_manual_sku_release;
 assert.equal(meta.policy_sha256,hash);assert.equal(meta.parent_policy_sha256,'ca7ddff7b1f4a98ed5e49b77fee73dac4b929c51cc12fe5f891d399b3d29ce49');assert.deepEqual(meta.allowed_added,[]);assert.deepEqual(meta.schema_changes,[]);
});

test('Factory PO requires current identity and positive capability; ordinary actions remain usable',async()=>{
 for(const [policy,flag,allowed] of [[config.policy_sha256,true,true],[config.policy_sha256,false,false],[previous,true,false]]){
  const h=harness(policy,true,true,true,flag);await h.guard.ready();assert.equal(h.guard.canSetRequestFactoryPo(),allowed);
  await h.post('requestOrder.send.status');const before=h.calls.length;
  const fields={transition:'approve',factory_po_numbers:{T1:'F-1'}};
  if(allowed)await h.post('updateRequestOrderStatus',fields);
  else{await assert.rejects(h.post('updateRequestOrderStatus',fields),/PRODUCTION_FACTORY_PO_BACKEND_UPDATE_REQUIRED/);await assert.rejects(h.post('updateRequestOrderStatus',{payload:fields}),/PRODUCTION_FACTORY_PO_BACKEND_UPDATE_REQUIRED/);assert.equal(h.calls.length,before);}
 }
});
for(const policy of [v402,previous])test('exact prior policy preserves ordinary actions but cannot dispatch new option '+policy.slice(0,8),async()=>{
 const h=harness(policy);await h.guard.ready();assert.equal(h.guard.canMergeRequestTiers(),false);
 assert.equal(h.guard.canEditMixedCartonNumbers(),policy===previous);
 assert(h.guard.isActionAllowed('requestOrderDraft.job.continue'));await h.post('updateRequestOrderStatus',{transition:'submit'});
 await h.post('requestOrder.send.status',{});const before=h.calls.length;
 await assert.rejects(h.post('updateRequestOrderStatus',{transition:'set_po_grouping',po_grouping_mode:'MERGED'}),/PRODUCTION_PO_GROUPING_BACKEND_UPDATE_REQUIRED/);
 await assert.rejects(h.post('updateRequestOrderStatus',{payload:{transition:'set_po_grouping'}}),/PRODUCTION_PO_GROUPING_BACKEND_UPDATE_REQUIRED/);
 assert.equal(h.calls.length,before);
});
test('new option needs exact new identity and both feature flags',async()=>{
 for(const [server,client] of [[true,true],[false,true],[true,false]]) {
  const h=harness(config.policy_sha256,server,client);await h.guard.ready();assert.equal(h.guard.canMergeRequestTiers(),server&&client);
  if(server&&client)await h.post('updateRequestOrderStatus',{transition:'set_po_grouping',po_grouping_mode:'MERGED'});
  else await assert.rejects(h.post('updateRequestOrderStatus',{transition:'set_po_grouping'}),/BACKEND_UPDATE_REQUIRED/);
 }
 const wrong=harness('untrusted');await assert.rejects(wrong.guard.ready(),/IDENTITY_MISMATCH/);assert.equal(wrong.guard.canMergeRequestTiers(),false);
});

test('prior grouping release preserves existing operations but cannot dispatch manual SKU additions',async()=>{
 const h=harness('ca7ddff7b1f4a98ed5e49b77fee73dac4b929c51cc12fe5f891d399b3d29ce49');await h.guard.ready();
 assert.equal(h.guard.canMergeRequestTiers(),true);assert.equal(h.guard.canEditMixedCartonNumbers(),true);assert.equal(h.guard.canAddRequestSku(),false);
 await h.post('updateRequestOrderLineQty',{lines:[{request_order_line_id:'SYNTHETIC',approved_qty:10}]});const before=h.calls.length;
 await assert.rejects(h.post('updateRequestOrderLineQty',{lines:[{new_line:true,manual_add_key:'ADD_SYNTHETIC_123456789'}]}),/PRODUCTION_MANUAL_SKU_BACKEND_UPDATE_REQUIRED/);assert.equal(h.calls.length,before);
});

test('manual SKU addition requires the exact new identity and a positive backend capability',async()=>{
 for(const [policy,flag,allowed] of [[config.policy_sha256,true,true],[config.policy_sha256,false,false],['ca7ddff7b1f4a98ed5e49b77fee73dac4b929c51cc12fe5f891d399b3d29ce49',true,false]]){
  const h=harness(policy,true,true,flag);await h.guard.ready();assert.equal(h.guard.canAddRequestSku(),allowed);
  const p={payload:{lines:[{new_line:true,manual_add_key:'ADD_SYNTHETIC_123456789'}]}};
  const before=h.calls.length;if(allowed)await h.post('updateRequestOrderLineQty',p);else{await assert.rejects(h.post('updateRequestOrderLineQty',p),/PRODUCTION_MANUAL_SKU_BACKEND_UPDATE_REQUIRED/);assert.equal(h.calls.length,before);}
 }
});
test('actual production gate refuses a partial sync with the previous procurement module',()=>{
 const {extract}=require(path.join(base,'assets/tests/ad4/extract.cjs'));
 const source=extract(read('assets/specs/active/apps-script/01_router.gs'),n=>['rtrProductionTargetCheck_','rtrProductionGateInfo_'].includes(n),()=>false).map(x=>x.text).join('\n');
 const stamps=Object.fromEntries(profile.module_stamps.map(m=>[m.symbol,m.expected]));
 const c={RTR_PRODUCTION_PROFILE_:profile,SpreadsheetApp:{getActiveSpreadsheet:()=>({getId:()=> 'SYNTHETIC'})},rtrSha256Hex_:()=>profile.db_fp,
  prodExpectedDbId_:()=> 'SYNTHETIC',sysGlobalValue_:symbol=>stamps[symbol],PROC_BUILD_VERSION_:stamps.PROC_BUILD_VERSION_,requestOrderDraftV2FlatCutoverEnabled_:()=>true};
 vm.createContext(c);vm.runInContext(source,c);assert.equal(c.rtrProductionGateInfo_().request_po_grouping_enabled,true);
 assert.equal(c.rtrProductionGateInfo_().request_manual_sku_add_enabled,true);
 assert.equal(c.rtrProductionGateInfo_().request_factory_po_enabled,false);
 c.RO_FACTORY_PO_CONTRACT_VERSION_=1;c.roFactoryPoRead_=()=>null;
 assert.equal(c.rtrProductionGateInfo_().request_factory_po_enabled,true);
 delete c.roFactoryPoRead_;assert.equal(c.rtrProductionGateInfo_().request_factory_po_enabled,false);
 stamps.PROC_BUILD_VERSION_='PO-MAIN-20261209-13-V1-LISTINGFC2-ONGOINGT21';
 assert.equal(c.rtrProductionTargetCheck_().code,'PRODUCTION_MODULE_MISMATCH');assert.equal(c.rtrProductionGateInfo_().request_po_grouping_enabled,false);
});
test('canonical API normalizer reads only one valid mode record and preserves unknown metadata as invalid',()=>{
 const {extract}=require(path.join(base,'assets/tests/ad4/extract.cjs'));
 const source=extract(read('assets/js/api/operation-system-db-api.js'),n=>n==='requestOrderPoGroupingMode',()=>false)[0].text;
 const mode=new Function(source+';return requestOrderPoGroupingMode;')();
 assert.equal(mode(''),'SPLIT');assert.equal(mode('Text\nKM_PO_GROUPING_V1:{"mode":"MERGED"}'),'MERGED');
 for(const value of ['KM_PO_GROUPING_V1:bad','KM_PO_GROUPING_V1:{"mode":"ALL"}','KM_PO_GROUPING_V1:{"mode":"MERGED","extra":1}','KM_PO_GROUPING_V1:{"mode":"MERGED"}\nKM_PO_GROUPING_V1:{"mode":"MERGED"}'])assert.equal(mode(value),'INVALID');
});
