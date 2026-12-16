'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.SHIPMENT_NUMBERING_ROOT||path.resolve(__dirname,'../..'),base=process.env.SHIPMENT_BASE_ROOT||root;
const {extract}=require(path.join(base,'assets/tests/ad4/extract.cjs'));
const source=fs.readFileSync(path.join(root,'assets/js/pages/shipping-history.js'),'utf8');
const code=extract(source,n=>['_shUpd_','_shUnknown11_'].includes(n),()=>false).map(x=>x.text).join('\n');
function host(error){
 const holds=[],alerts=[];let reads=0,calls=0;
 const c=vm.createContext({window:{KM:{DB:{updateShipment:async()=>{calls++;throw error;}}}},Promise,setTimeout,clearTimeout,
  _shInFlight_:{},SH_UPD_PHASE_17_:{},SH_AFTER_SENT_17_:{},SH_LAST_SENT_17_:{},SH_PAGE_SESS_17_:'fixture',SH_UPD_WAIT_DEFAULT_MS_15C_:1000,
  _shPerf17_:()=>0,_shChangedFields17_:()=>({}),_shHoldCard_:()=>()=>{},_shSaveHoldSet17_:(...args)=>holds.push(args),
  alert:s=>alerts.push(s),_shLoadAndRender:()=>{reads++;}});
 vm.runInContext(code,c);return {c,holds,alerts,get reads(){return reads;},get calls(){return calls;}};
}
test('known server packing failure without zero-write proof holds and reads instead of replaying',async()=>{
 const error=Object.assign(new Error('Partial note write'),{kmServerAnswered:true,code:'SHIPMENT_UPDATE_FAILED',zero_write:false});
 const h=host(error);
 await assert.rejects(h.c._shUpd_('S',{packing_carton_numbers:[{blockId:'M',start:16,end:16}]},null),e=>e===error&&e.kmPackingOutcomeUnknown===true);
 assert.equal(h.c._shUnknown11_('S',error,'Save'),true);assert.equal(h.holds.length,1);assert.equal(h.reads,1);assert.equal(h.calls,1);
});
test('typed zero-write refusal and ordinary saves retain their existing classification',async()=>{
 for(const [payload,zero] of [[{packing_carton_numbers:[]},true],[{note:'ordinary'},false]]){
  const error=Object.assign(new Error('Refused'),{kmServerAnswered:true,code:'SHIPMENT_UPDATE_FAILED',zero_write:zero});
  const h=host(error);await assert.rejects(h.c._shUpd_('S',payload,null));
  assert.equal(error.kmPackingOutcomeUnknown,undefined);assert.equal(h.c._shUnknown11_('S',error,'Save'),false);assert.equal(h.holds.length,0);assert.equal(h.calls,1);
 }
});
