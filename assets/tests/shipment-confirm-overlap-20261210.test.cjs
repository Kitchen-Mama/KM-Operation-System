'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict'),{test}=require('node:test');
const file=path.join(__dirname,'live-confirm-main-20261208.test.cjs'),src=fs.readFileSync(file,'utf8'),m=new Module(file,module);m.filename=file;m.paths=module.paths;
m._compile(src.slice(0,src.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',file);
test('another shipment can be accepted and claimed while the first has a live document render lease',()=>{
 const w=m.exports.world();let seq=0;w.c.Utilities.getUuid=()=> (++seq).toString(16).padStart(8,'0')+'-0000-4000-8000-000000000000';
 w.install();w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss);
 w.c.scjPatch_(led,2,{state:'RUNNING',stage:'DOCUMENTS',dispatch_outcome:'DISPATCHED',lease_owner:'FIRST',lease_until_ms:w.now.value+600000});
 const row=w.tables.shipments.data[1].slice();row[0]='S2';w.tables.shipments.data.push(row);w.tables.shipment_lines.data.push(['S2','L2','SKU2',10]);
 const r=w.c.handleShipmentConfirmAccept_(w.request('S2','REQ-SECOND'));assert.equal(r.accepted,true,JSON.stringify(r));
 const claim=w.c.scjClaim_(led,'SECOND',{},w.c.scjEnvironmentId_(),true);assert.equal(claim.job.shipment_id,'S2');
 assert.equal(w.c.scjRows_(led)[0].lease_owner,'FIRST');assert.equal(w.counts.dispatch,0);
});
