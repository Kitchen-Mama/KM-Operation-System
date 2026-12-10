'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../tools/apps-script-diagnostics/TEMP_SHIPMENT_SNAPSHOT_AUDIT_20261210.gs'),'utf8');
test('targeted snapshot audit preserves inner refusal, does not write or finalize, and rejects moving/incorrect identities',()=>{
 for(const mode of ['blocked','ready','moving','wrong']){
  let reads=0,logged;
  const c=vm.createContext({SpreadsheetApp:{openById:id=>{assert.equal(id,'DB');return {}; }},prodExpectedDbId_:()=> 'DB',
   sfoStr_:v=>String(v??''),sfoReadTable_:()=>{reads++;return [{shipment_id:'SH-A6262AC2-E',external_shipment_id:mode==='wrong'?'OTHER':'FBA15GMX418R',status:'shipped',updated_at:mode==='moving'&&reads>1?'NEW':'OLD',final_output_validated_digest:'PROOF'}];},
   docReadSnapshot_:()=>null,sfoRetryBuild_:()=>({ok:mode==='ready',error:'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED',validated_digest:'PROOF',rebuilt_digest:'DIFFERENT'}),
   dgsGeneratedFor_:()=>[],Logger:{log:s=>logged=JSON.parse(s)}});
  vm.runInContext(source,c);
  if(mode==='wrong'){assert.throws(()=>c.auditFBA15GMX418RReadOnly20261210(),/IDENTITY_MISMATCH/);assert.equal(logged,undefined);continue;}
  const r=c.auditFBA15GMX418RReadOnly20261210();assert.equal(r.business_writes,0);
  if(mode==='moving'){assert.equal(r.verdict,'INCONCLUSIVE_SOURCE_CHANGED');assert.equal(r.snapshot_retry_check,null);}
  else {assert.equal(r.snapshot_retry_check.error,'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED');assert.equal(r.verdict,mode==='ready'?'SNAPSHOT_REBUILD_PROOF_VALID':'SNAPSHOT_REBUILD_BLOCKED');}
 }
 assert(!/setValue|appendRow|setProperty|sfoFinalizeWith_|handle.*Confirm|dgsGenerateShipmentDocuments_|newTrigger/.test(source));
});
