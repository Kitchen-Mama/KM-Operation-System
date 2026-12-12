'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/request-order.js'), 'utf8');
test('Ongoing shows only numeric site supply, with zero when no site quantity; no markers or business-data mutation', () => {
    const code = extract(source, n => ['_roOngoingCellHtml', '_roFmt'].includes(n), () => false).map(x => x.text).join('\n');
    const c = vm.createContext({}); vm.runInContext(code, c);
    for (const [qty, expected] of [[null, '0'], [undefined, '0'], [0, '0'], [720, '720'], [1234, '1,234'], [-1, '0'], [NaN, '0']]) {
        const row = { totalOngoingOrders: qty, ongoingDetail: { review: [{ qty: 100 }], unallocated: [{ qty: 300 }], uncounted: [{ reason: 'UNKNOWN_PO_STATUS' }] } };
        const before = JSON.stringify(row); assert.equal(c._roOngoingCellHtml(row), expected); assert.equal(JSON.stringify(row), before);
    }
});
test('PO diagnostics and overseas flow remain present and separate from the Ongoing display', () => {
    assert.match(source, /Not counted: /); assert.match(source, /SKU unallocated/); assert.match(source, /SKU needs review/);
    assert.match(source, /function _roReadOverseasAllocation_\(item, ongoingOnly\)/);
    assert.match(source, /function _roOverseasDetailHtml_/);
    const ongoing = extract(source, n => n === '_roOngoingCellHtml', () => false)[0].text;
    assert.doesNotMatch(ongoing, /_roOverseas|thirdParty|incomingQty/);
    assert.match(source, /async function _roPrepareSendPlan_/);
});

test('published page loads the actual Ongoing owner before request-order and displays mixed-company rights',()=>{
    const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
    assert(index.indexOf('core/supply-planning-ongoing-order-projection.js')<index.indexOf('pages/request-order.js'));
    const code=extract(source,n=>/^_roOg/.test(n),n=>/^_roOg/.test(n)).map(x=>x.text).join('\n');
    const c=vm.createContext({});vm.runInContext(code,c);
    const kmoop=require('../js/core/supply-planning-ongoing-order-projection.js');
    const raw=[{purchase_order_line_id:'L',purchase_order_id:'P',sku:'S',company:'ResTW',ordered_qty:100,completed_qty:20,shipped_qty:0,km_qty:30,resus_qty:20,restw_qty:50,requested_qty:100,expected_completion_date:'2026-12-10'}];
    const sites=Object.fromEntries(['KM','ResUS','ResTW'].map(company=>[c._roOgSite_(company,'US','Amazon'),{company,country:'US',marketplace:'Amazon'}]));
    const result=c._roOgSku_(raw,{sku:'S',kmoop,statusOf:()=> 'issued',registered:{KM:'KM',RESUS:'ResUS',RESTW:'ResTW'},rolUse:{},sourcesOf:()=>[],sites,fcBasis:()=>100,poDay:()=>''});
    assert.equal(result.review.length,0,JSON.stringify(result));assert.equal(result.uncounted.length,0);
    assert.deepEqual(['KM','ResUS','ResTW'].map(co=>result.bySite[c._roOgSite_(co,'US','Amazon')].reduce((n,x)=>n+x.qty,0)),[24,16,40]);
});

test('canonical monthly result replaces ownership-only display with cross-company planned quantity',()=>{
 const code=extract(source,n=>['_roApplyOngoingPlan_','_roOngoingCellHtml','_roFmt','_roEsc'].includes(n),()=>false).map(x=>x.text).join('\n');
 const c=vm.createContext({});vm.runInContext(code,c);
 const item={sku:'S',totalOngoingOrders:0,ongoingDetail:{site:[],skuTotal:600,draft:{qty:0,lines:0}}};
 c._roApplyOngoingPlan_(item,[{sku:'S',ongoingAllocationVersion:'ONGOING_COMPANY_T2_V1',ongoingTimingSources:[{incomingId:'L~ResTW||KM||T2',qty:100,effectiveDate:'2027-02-01',allocationMode:'SURPLUS_TRANSFER'}]}]);
 assert.match(c._roOngoingCellHtml(item),/>100<\/span>/);assert.match(c._roOngoingCellHtml(item),/original site share: 0/);assert.equal(item.ongoingDetail.site[0].date,'2027-02-01');
 c._roApplyOngoingPlan_(item,[{sku:'S',ongoingTimingSources:[]}]);assert.match(c._roOngoingCellHtml(item),/Unavailable/);assert.match(c._roOngoingCellHtml(item),/ONGOING_RESULT_NOT_CONFIRMED/);
});

test('API DTO preserves an explicit monthly product but never a client calculation date',()=>{
 const {parser}=require('./po-main-core-helpers.cjs'),src=fs.readFileSync(path.join(root,'assets/js/api/km-api-foundation.js'),'utf8');
 let found;function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id.name==='buildRecommendationRequestDTO')found=n;for(const [k,v]of Object.entries(n)){if(k==='start'||k==='end')continue;if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')visit(v);}}
 visit(parser().parse(src,{ecmaVersion:'latest'}));assert(found);
 const dto=new Function('isObj','normName','API_VERSION','makeRequestId',src.slice(found.start,found.end)+';return buildRecommendationRequestDTO;')(x=>x&&typeof x==='object',x=>String(x||'').trim(),'v1',()=> 'SYNTHETIC');
 assert.equal(dto({planningProduct:'ORDER_PLANNING',calculationMonth:'2099-01'}).payload.planningProduct,'ORDER_PLANNING');
 assert.equal(dto({planningProduct:'ORDER_PLANNING',readPurpose:'STOCK_DISPLAY'}).payload.readPurpose,'STOCK_DISPLAY');
 assert.equal(dto({planningProduct:'ORDER_PLANNING',readPurpose:'ONGOING_DISPLAY'}).payload.readPurpose,'ONGOING_DISPLAY');
 assert.equal(dto({readPurpose:'STOCK_DISPLAY'}).payload.readPurpose,undefined);
 assert.equal(dto({}).payload.planningProduct,undefined);assert.equal(dto({calculationMonth:'2099-01'}).payload.calculationMonth,undefined);
});
