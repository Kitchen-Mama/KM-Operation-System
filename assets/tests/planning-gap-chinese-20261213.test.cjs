'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {evidenceFixture,frontend}=require('./planning-gap-proof-20261212.test.cjs');
function render(row,tier='T1'){
 const context=vm.createContext({window:{},console,_opYmOf_:v=>String(v).slice(0,7),_opRecoExpandedItem:()=>({}),_opMatRowFor_:()=>row,_opGapProvisionalFor_:()=>false,_opMatRowIsCurrent_:()=>true});
 vm.runInContext(frontend,context);context._roOpenModal=(title,html)=>{context.output={title,html};};context.roOpenGapProof({getAttribute:()=>tier});return context.output;
}
test('Chinese explanation separates gap, production need and carton batch using unchanged evidence',()=>{
 const row=evidenceFixture(),before=JSON.stringify(row),view=render(row);
 assert.equal(view.title,'缺口怎麼算？');for(const text of ['本期缺口','本期建議新下單','9,677','8,189','1,749','6,120','較晚到貨留到後期使用','交期仍須另行確認'])assert(view.html.includes(text),text);
 assert.equal(JSON.stringify(row),before);assert.doesNotMatch(view.html,/<details[^>]*\bopen\b/);
 const visibleMarkup=view.html.replace(/<details[\s\S]*?<\/details>/g,'');assert(!visibleMarkup.includes('SOURCE-'));assert(!visibleMarkup.includes('RUN-A'));assert(!visibleMarkup.includes('fc_regular_forecast'));
});
test('Chinese zero and unavailable states do not invent a purchase or historical source',()=>{
 assert.match(render(evidenceFixture(),'T2').html,/本期沒有缺口/);
 const row=evidenceFixture();row.note='old';const view=render(row);assert.match(view.html,/沒有可核對/);assert.doesNotMatch(view.html,/本期建議新下單/);
});
test('missing current-month evidence is not described as a confirmed zero',()=>{
 const row=evidenceFixture(),segments=row.note.split(' | '),i=segments.findIndex(s=>s.startsWith('GAP_TRACE_V1:')),p=JSON.parse(decodeURIComponent(segments[i].slice(13)));
 p.parts[0].currentMonth=null;segments[i]='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify(p));row.note=segments.join(' | ');
 const view=render(row);assert.match(view.html,/本月需求待確認/);assert.match(view.html,/不能判定為已確認的 0/);
});

test('policy zero and explicit source zero are explained differently; legacy missing evidence stays unknown',()=>{
 for(const provenance of ['DEFAULT_ZERO_MISSING_YEAR','DEFAULT_ZERO_BLANK_MONTH','EXPLICIT_ZERO']){
  const row=evidenceFixture(),segments=row.note.split(' | '),i=segments.findIndex(s=>s.startsWith('GAP_TRACE_V1:')),p=JSON.parse(decodeURIComponent(segments[i].slice(13)));
  p.parts[0].currentMonth.forecast={regularBase:0,targetPct:100,adjustedRegular:0,special:9677,provenance,policy:'READY_MISSING_ZERO_V1'};
  segments[i]='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify(p));row.note=segments.join(' | ');const view=render(row);
  assert.match(view.html,provenance==='EXPLICIT_ZERO'?/明確填 0/:/依已核准規則以 0 計算/);assert.doesNotMatch(view.html,/本月需求待確認/);
 }
});
test('Chinese multi-line totals sum the stored lines and escape untrusted source labels',()=>{
 const row=evidenceFixture(),segments=row.note.split(' | '),i=segments.findIndex(s=>s.startsWith('GAP_TRACE_V1:')),p=JSON.parse(decodeURIComponent(segments[i].slice(13)));
 const part=JSON.parse(JSON.stringify(p.parts[0]));part.openingSource='<img src=x onerror=alert(1)>';part.incoming[0].id='<script>bad()</script>';p.parts.push(part);
 for(let t=1;t<=4;t++)for(const f of ['demand_qty','gap_qty','suggested_qty','new_production_need_qty','period_use_qty','carry_out_qty'])row['t'+t+'_'+f]*=2;
 segments[i]='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify(p));row.note=segments.join(' | ');
 const view=render(row);assert(view.html.includes('16,378'));assert(view.html.includes('12,240'));assert(view.html.includes('供給明細 2'));assert(!view.html.includes('<img'));assert(!view.html.includes('<script>'));assert(view.html.includes('&lt;script&gt;'));
});
