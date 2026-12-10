'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{test}=require('node:test'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const dir='assets/specs/active/apps-script/',read=n=>fs.readFileSync(dir+n,'utf8').replace(/\r\n/g,'\n'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
test('34 differs from the reviewed V1 only by private proof-matching recovery and its internal value-gate request',()=>{
 let s=read('34_shipment_final_output_handlers.gs');const fn=extract(s,n=>n==='sfoRecoverNoRateLabel_',()=>false)[0];assert(fn);s=s.replace(fn.text+'\n','');
 s=s.replace('var g = dgsFrozenValueGate_(ss, shipmentId, { recover_confirm_no_rate_label: true });','var g = dgsFrozenValueGate_(ss, shipmentId);');
 const added="if (proof !== dig) {\nvar restored = sfoRecoverNoRateLabel_(ss, sh, g.built, proof);\nif (!restored) return { ok: false, error: 'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED', validated_digest: proof, rebuilt_digest: dig, correction: 'a master value changed since Confirm - an Owner-approved correction decides (nothing was written)' };\ng.built = restored;\n}";
 assert(s.includes(added));s=s.replace(added,"if (proof !== dig) return { ok: false, error: 'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED', validated_digest: proof, rebuilt_digest: dig, correction: 'a master value changed since Confirm - an Owner-approved correction decides (nothing was written)' };");
 assert.equal(sha(s),'da3457f31660ce9fc47c04b7dbbab76cd96797f7a73199f90ffc0060341fdbe7');
});
test('39 differs from V4 only by private recovery, nested error preservation and the template-owned PO unit default',()=>{
 let s=read('39_document_runtime_service.gs');const fn=extract(s,n=>n==='dgsSnapshotRefusal_',()=>false)[0];assert(fn);s=s.replace(fn.text+'\n','');
 for(const name of ['dgsReservationPending_','dgsPoFilenameSeries_','dgsPendingShipmentDtos_']){const f=extract(s,n=>n===name,()=>false)[0];assert(f);s=s.replace(f.text+'\n','');}
 for(const line of ["if (dgsReservationPending_(row)) return 'GENERATING';\n","if (!missing.length && !bad.length) dgsPoFilenameSeries_(model, values, fs);\n","var pending = dgsPendingShipmentDtos_(ss, entityType, entityId, docs, folderId);\nif (pending) return pending;\n"]){assert(s.includes(line));s=s.replace(line,'');}
 s=s.replace("reason: state === 'GENERATING' ? '' : meta.reason,\nmessage: state === 'GENERATING' ? '' : meta.text,","reason: meta.reason,\nmessage: meta.text,");
 const unitDefault="// Only the PO unit has an established template-owned default; never default quantities, money or dates.\nif (dgsStr_(v) === '' && m && m[1] === '_lines' && m[2] === 'factory_item_unit' &&\nph(f) === 'FACTORY_ITEM_UNIT' && dgsLc_(f.field_type) === 'collection_item' && dgsLc_(f.data_scope) === 'line' && r === 'text' && !t) v = dgsStr_(f.default_value);\n";
 assert(s.includes(unitDefault));s=s.replace(unitDefault,'');
 s=s.replace('function dgsFrozenValueGate_(ss, shipmentId, internal) {','function dgsFrozenValueGate_(ss, shipmentId) {');
 const added="if (internal && internal.recover_confirm_no_rate_label === true && SFO_DISPATCHED_STATUS_[sc.status] && sc.row && typeof sfoRecoverNoRateLabel_ === 'function') {\nvar restored = sfoRecoverNoRateLabel_(ss, sc.row, built, dgsStr_(sc.row.final_output_validated_digest));\nif (restored) built = restored;\n}\n";
 assert(s.includes(added));s=s.replace(added,'');
 s=s.replace('if (!snapOut.success) return dgsSnapshotRefusal_(shipmentId, snapOut);',"if (!snapOut.success) return { ok: false, reason: 'SNAPSHOT_PREREQUISITE_INVALID', shipment_id: dgsStr_(shipmentId), detail: snapOut };");
 assert.equal(sha(s),'ce94e8e46626d5ca7afc6d0b40d36c301e73b36892b61fc3847fe08f1f59c343');
});
