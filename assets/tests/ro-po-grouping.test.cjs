'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..'),base=process.env.BASE_MAIN_ROOT||root,gs='assets/specs/active/apps-script/';
const resolve=p=>path.join(fs.existsSync(path.join(root,p))?root:base,p),read=p=>fs.readFileSync(resolve(p),'utf8');
const {extract}=require(resolve('assets/tests/ad4/extract.cjs'));
const fixture=extract(read('assets/tests/order-mainline-phase1.cjs'),n=>['host','request','status','approved','convert'].includes(n),n=>['stockHeaders','movementHeaders'].includes(n)).map(x=>x.text).join('\n');
const f=new Function('assert','vm','read','gs','crypto',fixture+'\nreturn {host,request,status,convert};')(assert,vm,read,gs,crypto);
const code=extract(read('assets/tests/po-main-backend-transactions.test.cjs'),n=>n==='host',()=>false)[0].text;
const host=new Function('baseHost','vm','read','gs','extract',code+'\nreturn host;')(f.host,vm,read,gs,extract);
const order=h=>h.rows('request_orders')[0];
function option(h,id,mode='MERGED',extra={}){const o=order(h);return f.status(h,id,'set_po_grouping',{po_grouping_mode:mode,expected_po_grouping_mode:h.c.roPoGrouping_(o.note),expected_note:String(o.note||'').trim(),...extra});}
function approve(h,id){assert.equal(f.status(h,id,'submit').success,true);assert.equal(f.status(h,id,'approve').success,true);}
test('legacy default remains split, body-only merge cannot override persisted setting',()=>{
 const h=host(),id=f.request(h,['T1','T2','T3']);approve(h,id);
 const r=h.c.handleCreatePurchaseOrderFromRequest_({request_order_id:id,po_grouping_mode:'MERGED'});
 assert.equal(r.success,true);assert.equal(r.data.po_count,2);assert.equal(h.c.roPoGrouping_('plain note'),'SPLIT');
});
test('persist -> reload -> submit -> approve -> one merged PO; line buckets, quantities and backlinks preserved; retry zero-write',()=>{
 const h=host(),id=f.request(h,['T1','T2','T3']);
 h.put('request_orders','request_order_id',id,'note','Owner note');
 assert.equal(option(h,id).success,true);assert.match(order(h).note,/^Owner note\nKM_PO_GROUPING_V1:/);
 assert.equal(h.c.roPoGrouping_(order(h).note),'MERGED');approve(h,id);
 const r=f.convert(h,id);assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.data.po_count,1);
 const po=h.rows('purchase_orders')[0];assert.equal(po.request_bucket,'MERGED');assert.equal(po.total_qty,120);
 assert.deepEqual(h.rows('purchase_order_lines').map(l=>l.request_bucket),['T1','T2','T3']);
 assert(h.rows('request_order_lines').every(l=>h.rows('purchase_order_lines').some(p=>p.request_order_line_id===l.request_order_line_id&&p.purchase_order_line_id===l.purchase_order_line_id)));
 const before=h.writes();assert.equal(f.convert(h,id).data.reused,true);assert.equal(h.writes(),before);
});
test('grouping preserves company identity and different tier dates; no invented common header schedule',()=>{
 const h=host(),id=f.request(h,['T1','T2','T3']),lines=h.rows('request_order_lines');
 for(const [i,co] of ['KM','ResUS','ResTW'].entries()) {h.put('request_order_lines','request_order_line_id',lines[i].request_order_line_id,'company',co);h.put('request_order_lines','request_order_line_id',lines[i].request_order_line_id,'expected_ready_date','2027-0'+(i+1)+'-10');}
 assert.equal(option(h,id).success,true);approve(h,id);assert.equal(f.convert(h,id).success,true);
 assert.deepEqual(h.rows('purchase_order_lines').map(l=>l.company),['KM','ResUS','ResTW']);
 assert.equal(h.rows('purchase_orders')[0].expected_completion_date,'');
 assert.deepEqual(h.rows('purchase_order_lines').map(l=>l.expected_completion_date),['2027-01-10','2027-02-10','2027-03-10']);
});
for(const extra of [{po_grouping_mode:'ALL'},{expected_po_grouping_mode:'MERGED'},{expected_note:'stale'}])test('invalid/stale setting refuses zero-write '+JSON.stringify(extra),()=>{
 const h=host(),id=f.request(h),before=h.writes();const r=option(h,id,'MERGED',extra);assert.equal(r.success,false);assert.equal(r.zero_write,true);assert.equal(h.writes(),before);
});
for(const state of ['pending_approval','approved','converted_to_po','cancelled'])test('cannot change mode after Draft: '+state,()=>{
 const h=host(),id=f.request(h);h.put('request_orders','request_order_id',id,'request_status',state);const before=h.writes();
 assert.equal(option(h,id).code,'RO_PO_GROUPING_DRAFT_REQUIRED');assert.equal(h.writes(),before);
});
test('existing PO prevents changing mode even if Request status was incorrectly reverted to Draft',()=>{
 const h=host(),id=f.request(h);approve(h,id);assert.equal(f.convert(h,id).success,true);h.put('request_orders','request_order_id',id,'request_status','draft');
 const before=h.writes();assert.equal(option(h,id).code,'RO_PO_GROUPING_ALREADY_CONVERTING');assert.equal(h.writes(),before);
});
for(const key of ['currency','supplier_id','supplier_warehouse_id'])test('incompatible merged commercial identity refuses before PO writes: '+key,()=>{
 const h=host(),id=f.request(h,['T1','T2']);assert.equal(option(h,id).success,true);const line=h.rows('request_order_lines')[1];
 if(!h.tables.request_order_lines.grid[0].includes(key)){h.tables.request_order_lines.grid[0].push(key);h.tables.request_order_lines.grid.slice(1).forEach(row=>row.push(''));}
 h.put('request_order_lines','request_order_line_id',line.request_order_line_id,key,'OTHER');approve(h,id);const before=h.writes();
 assert.equal(f.convert(h,id).code,'RO_PO_GROUPING_COMMERCIAL_CONFLICT');assert.equal(h.writes(),before);assert.equal(h.rows('purchase_orders').length,0);
});
test('duplicate or malformed metadata never falls back to split',()=>{
 for(const note of ['KM_PO_GROUPING_V1:bad','KM_PO_GROUPING_V1:{"mode":"MERGED"}\nKM_PO_GROUPING_V1:{"mode":"SPLIT"}']) {
  const h=host(),id=f.request(h);h.put('request_orders','request_order_id',id,'note',note);approve(h,id);const before=h.writes();assert.equal(f.convert(h,id).code,'RO_PO_GROUPING_INVALID');assert.equal(h.writes(),before);
 }
});
test('setting can be reversed before submit and an identical save is a no-op',()=>{
 const h=host(),id=f.request(h);assert.equal(option(h,id).success,true);const before=h.writes();assert.equal(option(h,id).success,true);assert.equal(h.writes(),before);
 assert.equal(option(h,id,'SPLIT').success,true);assert.equal(h.c.roPoGrouping_(order(h).note),'SPLIT');
});
test('setting shares the existing write lock; a busy lock proves zero writes',()=>{
 const h=host(),id=f.request(h);h.c.LockService={getScriptLock:()=>({tryLock:()=>false})};const before=h.writes();
 const r=option(h,id);assert.equal(r.code,'PO_LOCK_UNAVAILABLE');assert.equal(r.zero_write,true);assert.equal(h.writes(),before);
});
for(const landed of [false,true])test('a setting write exception restores the header and verifies compensation; landed='+landed,()=>{
 const h=host(),id=f.request(h),sheet=h.tables.request_orders,original=sheet.getRange.bind(sheet),note=sheet.grid[0].indexOf('note')+1,before=JSON.stringify(h.rows('request_orders'));
 let once=false;sheet.getRange=(...args)=>{const range=original(...args),set=range.setValue;range.setValue=function(value){if(!once&&args[0]===2&&args[1]===note){once=true;if(landed)set.call(this,value);throw new Error('SYNTHETIC_SETTING_FAULT');}return set.call(this,value);};return range;};
 const r=option(h,id);assert.equal(r.success,false);assert.equal(r.rollback_verified,true);assert.equal(JSON.stringify(h.rows('request_orders')),before);
});
test('cancelled historical PO still prevents changing grouping',()=>{
 const h=host(),id=f.request(h);approve(h,id);const r=f.convert(h,id);h.put('purchase_orders','purchase_order_id',r.data.purchase_order_id,'order_status','cancelled');
 h.put('request_orders','request_order_id',id,'request_status','draft');const before=h.writes();assert.equal(option(h,id).code,'RO_PO_GROUPING_ALREADY_CONVERTING');assert.equal(h.writes(),before);
});
test('a damaged existing merged result is not reused or replaced by another PO',()=>{
 const h=host(),id=f.request(h,['T1','T2','T3']);assert.equal(option(h,id).success,true);approve(h,id);assert.equal(f.convert(h,id).success,true);
 h.tables.purchase_order_lines.grid.pop();const before=h.writes(),r=f.convert(h,id);assert.equal(r.success,false);assert.equal(r.error,'PO_CONVERSION_STATE_INCONSISTENT');assert.equal(h.writes(),before);assert.equal(h.rows('purchase_orders').length,1);
});
