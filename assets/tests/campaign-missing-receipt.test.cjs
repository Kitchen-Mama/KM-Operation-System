'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const {test}=require('node:test');
const {parts,read}=require('./helpers/write-command-flight-world.cjs');
const file=path.join(__dirname,'campaign-builder.test.cjs'),m=new Module(file,module);
m.filename=file;m.paths=module.paths;
const original=fs.readFileSync(file,'utf8');
m._compile(original.slice(0,original.indexOf("\ntest('Normal"))+'\nmodule.exports={world,body,row};',file);
const {world,body,row}=m.exports;
const source=read('assets/js/pages/fc-summary.js').replace(/^async function (saveEventUpdate|_evtCanonicalCreate_)/gm,'function $1');
const script=parts(source,['_evtCanonicalCreate_','saveEventUpdate'],['_evtCanonicalPending_']).replace(/^function (saveEventUpdate|_evtCanonicalCreate_)/gm,'async function $1');
const clone=x=>JSON.parse(JSON.stringify(x));
function form(){
 const h=world(),first=body();
 h.put('marketplaces','marketplace_id','SITE1','country','AU');
 for(const sku of ['A','B']){h.put('marketplace_skus','marketplace_sku_id','M'+sku,'country','AU');h.put('pricing_list','marketplace_sku_id','M'+sku,'currency','AUD');}
 first.scope={...first.scope,country:'AU',campaign_name:'Boxing Day',start_date:'2026-12-24',end_date:'2026-12-30'};
 first.lines=[{...row('A'),price_units:'AUD'}];assert.equal(h.call(first).success,true);
 const campaign={...first.scope,append_campaign_id:h.rows('campaigns')[0].campaign_id};
 const lines=[{marketplaceSkuId:'MB',sku:'B',regularPrice:100,currency:'AUD',dealPrice:80,fcQty:15}];
 const state={h,button:{textContent:'Save',disabled:false},store:{},calls:[],checks:[],alerts:[],confirms:[],accept:false,closed:0,mode:'lost-before'};
 const DB={envId:()=> 'FIXTURE',
  saveCampaignBundle:async p=>{state.calls.push(clone(p));if(state.mode==='lost-before')throw Error('Synthetic transport loss');const r=h.call(p);if(state.mode==='lost-after')throw Error('Synthetic lost acknowledgement');return r;},
  getCampaignBuilderStatus:async id=>{state.checks.push(id);return JSON.parse(h.c.handleCampaignBuilderStatus_({request_id:id}).getContent());},
  getCampaignBuilder:async scope=>JSON.parse(h.c.handleCampaignBuilderGet_({scope}).getContent())};
 const c=vm.createContext({window:{KM:{DB,campaignBuilderCore:{VERSION:'CAMPAIGN_BUILDER_V1'}},crypto:{getRandomValues:a=>a.fill(1)},confirm:message=>{state.confirms.push(message);return state.accept;}},
  document:{getElementById:()=>state.button},sessionStorage:{getItem:k=>state.store[k]||null,setItem:(k,v)=>{state.store[k]=v;},removeItem:k=>{delete state.store[k];}},
  demoOn:false,_evtSelectedSite:()=>{throw Error('New form validation must not run during receipt recovery');},
  FC_WRITE_:{UNKNOWN:'UNKNOWN',REFUSAL:'REFUSAL',SUCCESS:'SUCCESS'},FC_SLICE_:{EVENTS:'EVENTS'},
  _fcWriteBegin_:()=>true,_fcWriteEnd_:(_key,outcome)=>{state.outcome=outcome;},_evtAssistMethod:()=> 'manual',
  _fcAfterWriteScoped_:(_slice,done)=>done(),closeFcModal:()=>{state.closed++;},alert:message=>state.alerts.push(message)});
 vm.runInContext(script,c);
 return Object.assign(state,{c,DB,campaign,lines,run:()=>c._evtCanonicalCreate_(campaign,lines)});
}
test('missing receipt retains the original request and never retries on the status-only click',async()=>{
 const f=form();await f.run();const pending=clone(f.c._evtCanonicalPending_);
 await f.run();
 assert.equal(f.calls.length,1);assert.equal(f.checks.length,1);
 assert.equal(f.button.textContent,'Retry Previous Save');assert.equal(f.button.disabled,false);
 assert.equal(f.c._evtCanonicalPending_.request_id,pending.request_id);
 assert.deepEqual(clone(f.c._evtCanonicalPending_.lines),pending.lines);
 assert.equal(f.h.rows('campaign_sku_lines').length,1);assert.equal(f.outcome,'UNKNOWN');
});
test('cancelled recovery confirmation sends nothing and keeps all form entries',async()=>{
 const f=form();await f.run();await f.run();await f.run();
 assert.equal(f.calls.length,1);assert.equal(f.confirms.length,1);assert.equal(f.closed,0);
 assert.equal(f.lines[0].fcQty,15);assert.equal(f.button.textContent,'Retry Previous Save');
});
test('explicit recovery resends identical values once and appends AU Boxing Day without changing its old graph',async()=>{
 const f=form(),header=JSON.stringify(f.h.rows('campaigns')),oldFC=JSON.stringify(f.h.rows('fc_special_events')[0]);
 await f.run();await f.run();
 // Later edits must neither change the old request nor disappear when it is recovered.
 f.lines[0].fcQty=999;f.mode='normal';f.accept=true;await f.run();
 assert.equal(f.calls.length,2);assert.deepEqual(f.calls[0],f.calls[1]);
 assert.equal(f.calls[1].retry_missing_receipt,undefined);
 assert.equal(JSON.stringify(f.h.rows('campaigns')),header);assert.equal(JSON.stringify(f.h.rows('fc_special_events')[0]),oldFC);
 assert.equal(f.h.rows('fc_special_events')[1].fc_qty,15);
 assert.equal(f.lines[0].fcQty,999);assert.equal(f.closed,0);
 assert.equal(f.c._evtCanonicalPending_,null);assert.equal(f.button.textContent,'Save');assert.equal(f.outcome,'SUCCESS');
 assert.match(f.confirms[0],/B: 15/);assert.match(f.confirms[0],/newer form edits are NOT included/);
 const replay=f.h.call(f.calls[0]);assert.equal(replay.replayed,true);assert.equal(f.h.rows('campaign_sku_lines').length,2);
});
test('late original completion is reconciled without a second save or confirmation',async()=>{
 const f=form();await f.run();await f.run();
 assert.equal(f.h.call(f.calls[0]).success,true);
 f.accept=true;await f.run();
 assert.equal(f.calls.length,1);assert.equal(f.confirms.length,0);assert.equal(f.outcome,'SUCCESS');assert.equal(f.closed,0);
});
test('lost acknowledgement after commit reads the existing receipt and creates no duplicate',async()=>{
 const f=form();f.mode='lost-after';await f.run();await f.run();
 assert.equal(f.calls.length,1);assert.equal(f.checks.length,1);
 assert.equal(f.h.rows('campaign_sku_lines').length,2);assert.equal(f.outcome,'SUCCESS');
});
for(const code of ['PRODUCTION_ACTION_NOT_ENABLED','IMPORT_SCHEMA_NOT_PROVISIONED','HTTP_TRANSPORT_ERROR'])test('refused or failed status never offers a write: '+code,async()=>{
 const f=form();await f.run();f.DB.getCampaignBuilderStatus=async()=>({success:false,code,error:{code,message:'Synthetic refusal'}});
 f.accept=true;await f.run();await f.run();
 assert.equal(f.calls.length,1);assert.equal(f.confirms.length,0);assert.equal(f.button.textContent,'Check Save Status');
});
test('memory-held pending can recover even when browser session storage has no matching item',async()=>{
 const f=form();await f.run();Object.keys(f.store).forEach(k=>delete f.store[k]);
 await f.run();assert.equal(f.calls.length,1);assert.equal(f.button.textContent,'Retry Previous Save');
});
test('the real Save entry checks pending before new form validation or duplicate-SKU checks',async()=>{
 const f=form();await f.run();await f.c.saveEventUpdate();
 assert.equal(f.checks.length,1);assert.equal(f.calls.length,1);assert.equal(f.button.textContent,'Retry Previous Save');
});
test('a string zero-write flag is not proof that an unconfirmed save can be discarded',async()=>{
 const f=form();f.DB.saveCampaignBundle=async p=>{f.calls.push(clone(p));return {success:false,error:{code:'UNKNOWN',details:{zero_write:'true'}}};};
 await f.run();assert(f.c._evtCanonicalPending_);assert.equal(f.button.textContent,'Check Save Status');
});
test('verified save followed by a refresh failure is never described as nothing written',async()=>{
 const f=form();f.mode='normal';f.c._fcAfterWriteScoped_=()=>{throw Error('Synthetic refresh failure');};
 await f.run();
 assert.equal(f.outcome,'SUCCESS');assert.equal(f.h.rows('campaign_sku_lines').length,2);
 assert.match(f.alerts[0],/^Save verified; the display refresh failed/);
});
