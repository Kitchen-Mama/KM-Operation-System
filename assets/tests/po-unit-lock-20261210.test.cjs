'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const plain=x=>JSON.parse(JSON.stringify(x));
function mapper(){const c=vm.createContext({});for(const n of ['36_document_template_handlers.gs','39_document_runtime_service.gs'])vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script',n),'utf8'),c);return c;}
function unit(default_value='PCS'){return {placeholder:'FACTORY_ITEM_UNIT',field_type:'collection_item',data_scope:'line',data_source_path:'purchase_order_lines.factory_item_unit',collection_key:'LINE_ITEMS',required:true,is_active:true,format_rule:'text',default_value};}
const collection={placeholder:'LINE_ITEMS',field_type:'collection',data_scope:'line',collection_key:'LINE_ITEMS',is_active:true};
test('reported PO shape uses its configured PCS default, and SET templates retain SET',()=>{
 const c=mapper();for(const value of ['PCS','SET']){
 const fields=[collection,unit(value)],model={header:{},lines:[{sku:'CO1106-SG',ordered_qty:1000},{sku:'B',factory_item_unit:'BOX'}]},before=JSON.stringify({fields,model});
 const r=c.dgsPoMap_(model,fields);assert.equal(r.reason,'');assert.deepEqual(plain(r.values.LINE_ITEMS),[{FACTORY_ITEM_UNIT:value},{FACTORY_ITEM_UNIT:'BOX'}]);assert.equal(JSON.stringify({fields,model}),before);
 }
});
test('missing unit default still blocks and other required values cannot borrow configured defaults',()=>{
 const c=mapper();assert.equal(c.dgsPoMap_({header:{},lines:[{}]},[collection,unit('')]).reason,'DOCUMENT_REQUIRED_FIELD_MISSING');
 for(const key of ['ordered_qty','unit_cost','line_amount','expected_completion_date','sku']){
  const field={...unit('99'),placeholder:key.toUpperCase(),data_source_path:'purchase_order_lines.'+key};
  assert.equal(c.dgsPoMap_({header:{},lines:[{}]},[collection,field]).reason,'DOCUMENT_REQUIRED_FIELD_MISSING');
 }
 for(const change of [{data_source_path:'other.factory_item_unit'},{placeholder:'OTHER'},{data_scope:'header'}])assert.notEqual(c.dgsPoMap_({header:{},lines:[{}]},[collection,{...unit(),...change}]).reason,'');
});
function poWorld(){const file=path.join(__dirname,'order-mainline-po-documents.cjs'),source=fs.readFileSync(file,'utf8'),m=new Module(file,module);m.filename=file;m.paths=module.paths;
 m._compile(source.slice(0,source.indexOf("\ntest('actual Request"))+'\nmodule.exports={world};',file);return m.exports.world();}
test('real Send PO prepares and renders with template unit while retaining the existing issue gate',()=>{
 const h=poWorld();h.sheet('document_template_fields',h.c.DOCUMENT_TEMPLATE_FIELDS_HEADERS_,h.fields.concat({...unit(),field_id:'UNIT',template_id:'PO-TEMPLATE',document_type:'purchase_order'}));
 const p=h.prepare();assert.equal(p.ok,true,JSON.stringify(p));assert.equal(p.payload.collections.LINE_ITEMS[0].FACTORY_ITEM_UNIT,'PCS');
 assert.equal(h.files.length,0);assert.equal(h.po().order_status,'draft');
 const r=h.issue();assert.equal(r.success,true,JSON.stringify(r));assert.equal(h.po().order_status,'issued');
});
test('busy issue lock is a typed not-started refusal with no render or document reservation',()=>{
 const h=poWorld();h.c.LockService.getScriptLock=()=>({tryLock:()=>false,releaseLock(){throw Error('must not unlock an unowned lock');}});
 const r=h.issue();assert.equal(r.code,'PO_LOCK_UNAVAILABLE');assert.equal(r.zero_write,true);assert.equal(r.retryable,true);assert.equal(h.files.length,0);assert.equal(h.rows('generated_documents').length,0);assert.equal(h.po().order_status,'draft');
});
function browser(response,reject){
 const alerts=[],calls=[],source=fs.readFileSync(path.join(root,'assets/js/pages/purchase-order-overview.js'),'utf8');
 const c=vm.createContext({Promise,setTimeout,document:{getElementById:()=>({getAttribute:()=> 'draft'})},PO_STATUS_LABEL:{},alert:s=>alerts.push(s),confirm:()=>true,
 _poBeginCmd:()=>true,_poEndCmd(){},_poUnknown_:()=>false,_poHeaderGate_:()=>false,loadAndRender(){},
 window:{KM:{DB:{updatePurchaseOrderStatus:p=>{calls.push(p);return reject?Promise.reject(response):Promise.resolve(response);}}}}});
 const names=['_poSendLockMessage_','_poCanWaitForLock_','_poIssueWithLockWait_','sendPo'];
 const exposed=source.replace(/^    function /gm,'function ');
 vm.runInContext(extract(exposed,n=>names.includes(n),()=>false).map(f=>f.text).join('\n'),c);return{c,alerts,calls};
}
test('resolved and thrown typed lock refusals explain safe retry without replaying the command',async()=>{
 const env={success:false,stage:'lock',code:'PO_LOCK_UNAVAILABLE',zero_write:true};
 for(const reject of [false,true]){const w=browser(reject?{envelope:env}:env,reject);w.c.sendPo('P',{});await new Promise(setImmediate);assert.equal(w.calls.length,1);assert.match(w.alerts[0],/did not start/);assert.match(w.alerts[0],/not automatically retried/);}
});
test('finalization lock failure is not misclassified as zero-write or no document row',async()=>{
 const env={success:false,stage:'document_generation',document_stage:'finalize',document_generation:{reason:'LOCK_UNAVAILABLE',retryable:true}};
 const w=browser({envelope:env},true);w.c.sendPo('P',{});await new Promise(setImmediate);
 assert.match(w.alerts[0],/partial files may exist/);assert.doesNotMatch(w.alerts[0],/no document row was created|This request did not start/);assert.equal(w.calls.length,1);
});
