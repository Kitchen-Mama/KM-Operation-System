'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const source=fs.readFileSync('assets/js/pages/purchase-order-overview.js','utf8').replace(/^    function /gm,'function ');
const names=['confirmEdit','_poEditReadbackMatches_','_poEditUnverified_'];
const code=extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n');
function host(reply,readback){
 const events=[],alerts=[],fields=[['po_no','RCKM261201'],['supplier_expected_ready_date','2027-01-05']];
 let raw={po_no:'OLD',supplier_expected_ready_date:''};
 const overlay={querySelector:()=>({}),querySelectorAll:()=>fields.map(([k,value])=>({value,getAttribute:()=>k}))};
 const c=vm.createContext({Promise,Error,Number,String,Object,document:{getElementById:()=>overlay},
 window:{KM:{DB:{updatePurchaseOrderHeader:payload=>{events.push('write');return Promise.resolve(reply);}}}},
 _poEditDateProblems_:()=>[],_poBeginCmd:()=>true,_poEndCmd:()=>events.push('unlock'),
 _poBoundedReadback_:()=>{events.push('read');if(readback)raw=readback;return Promise.resolve(true);},
 modelById:()=>({o:{raw}}),toYMD:v=>String(v||'').slice(0,10),closeModal:()=>events.push('close'),
 _poUnknown_:()=>false,_poHeaderGate_:()=>false,alert:s=>alerts.push(s)});
 vm.runInContext(code,c);return {c,events,alerts};
}
test('edit closes only after all fields are ACKed and fresh DB values match',async()=>{
 const h=host({updated_fields:['po_no','supplier_expected_ready_date']},{po_no:'RCKM261201',supplier_expected_ready_date:'2027-01-05'});
 await h.c.confirmEdit('PO');assert.deepEqual(h.events,['write','read','close','unlock']);assert.deepEqual(h.alerts,[]);
});
test('old backend cannot silently ignore Factory PO No or Supplier Expected Ready',async()=>{
 const h=host({updated_fields:['inspection_date']});
 await h.c.confirmEdit('PO');assert.deepEqual(h.events,['write','unlock']);assert.match(h.alerts[0],/did not confirm.*po_no/);
});
test('stale/missing readback never dismisses editor as a successful save',async()=>{
 const h=host({updated_fields:['po_no','supplier_expected_ready_date']});
 await h.c.confirmEdit('PO');assert.deepEqual(h.events,['write','read','unlock']);assert.match(h.alerts[0],/could not be verified/);
});
