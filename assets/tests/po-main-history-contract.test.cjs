'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const site = path.resolve(process.env.PO_RELEASE_ROOT || root);
function dependency(rel) {
    const local=path.join(site,rel);
    return fs.readFileSync(fs.existsSync(local)||!process.env.BASE_MAIN_ROOT ? local : path.join(process.env.BASE_MAIN_ROOT,rel),'utf8');
}
const source = fs.readFileSync(path.join(site, 'assets/js/pages/purchase-order-list.js'), 'utf8');
const apiSource = dependency('assets/js/api/operation-system-db-api.js');
const gsSource = dependency('assets/specs/active/apps-script/50_api_v1_purchase_order_workspace.gs');
const html = fs.readFileSync(path.join(site, 'assets/html/pages/purchase-order-list.html'), 'utf8');
const css = fs.readFileSync(path.join(site, 'assets/css/pages/purchase-order-list.css'), 'utf8');

function fixture(status = 'completed', overrides = {}, extra = []) {
    return {purchase_orders:[{purchase_order_id:'P1',po_no:'PO-ONE',order_status:status,order_date:'2026-11-20',created_at:'2026-12-08',supplier_name:'Supplier A'}],
        purchase_order_lines:[{purchase_order_line_id:'L1',purchase_order_id:'P1',sku:'SKU-A',ordered_qty:10,completed_qty:10,shipped_qty:10,remaining_qty:0,...overrides},...extra],
        sku_details:[{sku:'SKU-A',category:'Kitchen',series:'Alpha'},{sku:'SKU-B',category:'Tools',series:'Beta'}],warehouses:[]};
}
function harness() {
    const elements = new Map();
    function element(id) {
        if (!elements.has(id)) elements.set(id, {id,value:'',innerHTML:'',textContent:'',hidden:false,style:{},dataset:{},
            querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},classList:{add(){},remove(){},toggle(){}}});
        return elements.get(id);
    }
    const document = {getElementById:element,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},removeEventListener(){}};
    const context = vm.createContext({window:{KM:{}},document,console,URL,Promise,alert(message){throw Error(message);},setTimeout,clearTimeout,
        fetch(){throw Error('Network forbidden');}});
    vm.runInContext(apiSource, context, {filename:'real-db-api.js'});
    vm.runInContext(gsSource, context, {filename:'real-po-workspace.gs'});
    const hooks = `window.__historyTest = {knownQuantity,remainingEvidence,adaptListWorkspace,isHistoryOrder,buildModels,applyFilters,renderPoGroup,tableHeadHtml,validPoDay,
        historyState,polDateState,polHandlePresetClick,polApplyDateRange,polCloseDateModal,renderHistory,_polRefresh_,_polRenderError_,poNumbers,poOriginalHtml,
        setModel(m){_polReadModel=m;},setRead(s){_polReadState=s;},setOwner(o){dateOwner=o;},setMainPage(p){polPage=p;},
        state(){return {page:polPage,tab:polTab,filters:polFilterState,dateOwner,read:_polReadState};}};`;
    vm.runInContext(source.replace(/\}\)\(\);\s*$/, hooks + '\n})();'), context, {filename:'candidate-list.js'});
    const h = context.window.__historyTest;
    function dto(raw) { return context.poWorkspaceBuild_(raw, {page:{number:1,size:2000}}); }
    function models(raw, mutate) { const data=dto(raw); if(mutate)mutate(data); h.setModel(h.adaptListWorkspace(data)); return h.buildModels(); }
    return {h,context,element,dto,models};
}
function query(overrides={}) { return {filters:{supplier:[],category:[],series:[]},dates:{createdFrom:'',createdTo:''},sku:'',...overrides}; }
function serial(value) { return JSON.parse(JSON.stringify(value)); }

test('real workspace + real adapter: completed all-zero order is historical', () => {
    const {models,h}=harness(); assert.equal(h.isHistoryOrder(models(fixture())[0]),true);
});
for (const status of ['issued','in_production','partial_completed','draft','shipped','partial_shipped','cancelled','closure']) {
    test(status+' zero balance is not historical',()=>{const {models,h}=harness();assert.equal(h.isHistoryOrder(models(fixture(status))[0]),false);});
}
test('completed with any positive line stays main; SKU match cannot remove the other line',()=>{
    const {models,h}=harness();const m=models(fixture('completed',{},[{purchase_order_line_id:'L2',purchase_order_id:'P1',sku:'SKU-B',completed_qty:10,shipped_qty:3,remaining_qty:7}]));
    const visible=h.applyFilters(m.filter(x=>!h.isHistoryOrder(x)),query({sku:'SKU-A'}));
    assert.equal(visible.length,1);assert.equal(visible[0].lines.length,2);assert.equal(visible[0].skuRows.length,2);
});
for(const bad of ['invalid','0junk','',null,-1,Infinity,true]) {
    test('persisted remaining '+String(bad)+' never proves zero via adapter coercion',()=>{
        const {models,h}=harness();const changes={remaining_qty:bad};
        // Blank cells may have a valid backend-derived remaining, so remove proof of its inputs too.
        if(bad===''||bad===null)changes.completed_qty='';
        assert.equal(h.isHistoryOrder(models(fixture('completed',changes))[0]),false);
    });
}
test('actual adapter loses invalid DTO; local evidence prevents accidental history',()=>{
    const {models,h,context,dto}=harness();const data=dto(fixture());data.detailsByPurchaseOrderId.P1.lines[0].remainingQty='invalid';
    assert.equal(context.window.KM.DB.adaptPurchaseOrderWorkspace(data).lines[0].remainingQty,0);
    h.setModel(h.adaptListWorkspace(data));assert.equal(h.isHistoryOrder(h.buildModels()[0]),false);
    assert.equal(models(fixture('completed',{remaining_qty:'invalid'}))[0].lines[0].l.remainingQty,0);
});
test('missing DTO cannot borrow normalized raw zero; mismatched DTO/raw cannot prove zero',()=>{
    const {models,h}=harness();
    for(const remaining of [undefined,'',5]) assert.equal(h.isHistoryOrder(models(fixture(),data=>{data.detailsByPurchaseOrderId.P1.lines[0].remainingQty=remaining;})[0]),false);
});
test('known backend fallback is allowed only with known nonnegative raw completed/shipped',()=>{
    const {models,h}=harness(); assert.equal(h.isHistoryOrder(models(fixture('completed',{remaining_qty:''}))[0]),true);
    for(const field of ['completed_qty','shipped_qty'])for(const value of ['invalid','',null,-1])assert.equal(h.isHistoryOrder(models(fixture('completed',{[field]:value}))[0]),false);
});
test('no lines and cancelled lines are not proof of a historical order',()=>{
    const {models,h}=harness();const raw=fixture();raw.purchase_order_lines=[];assert.equal(h.isHistoryOrder(models(raw)[0]),false);
    for(const status of ['cancelled','canceled'])assert.equal(h.isHistoryOrder(models(fixture('completed',{line_status:status}))[0]),false);
});
test('legacy normalization cannot turn missing completed/shipped evidence into history',()=>{
    const {h,context}=harness();
    for(const field of ['completed_qty','shipped_qty']) {
        const raw=fixture().purchase_order_lines[0];delete raw[field];
        const line=context.window.KM.DB.normalizePurchaseOrderLine(raw);
        assert.equal(line[field==='completed_qty'?'completedQty':'shippedQty'],0);
        assert.equal(h.isHistoryOrder({status:'completed',lines:[{l:line,remainingEvidence:h.remainingEvidence(line)}]}),false);
    }
});
test('duplicate/missing IDs fail conservative; evidence does not mutate source DTO or global adapter',()=>{
    const {models,h,dto}=harness();const raw=fixture();raw.purchase_order_lines.push({...raw.purchase_order_lines[0]});
    assert.equal(h.isHistoryOrder(models(raw)[0]),false);
    assert.equal(h.isHistoryOrder(models(fixture('completed',{purchase_order_line_id:''}))[0]),false);
    const data=dto(fixture());const before=JSON.stringify(data);h.adaptListWorkspace(data);assert.equal(JSON.stringify(data),before);
});
test('main/history are complementary at order level across statuses and quantities',()=>{
    const {models,h}=harness();for(const status of ['completed','partial_completed','in_production','issued'])for(const remaining of [0,3,'invalid']) {
        const m=models(fixture(status,{remaining_qty:remaining}))[0];assert.equal([m].filter(h.isHistoryOrder).length+[m].filter(x=>!h.isHistoryOrder(x)).length,1);
    }
});
test('duplicate SKU retains all quantities and an unknown line cannot be hidden by aggregation',()=>{
    const {models,h}=harness();const raw=fixture();raw.purchase_order_lines.push({...raw.purchase_order_lines[0],purchase_order_line_id:'L2',remaining_qty:'invalid'});
    const m=models(raw)[0];assert.equal(m.skuRows.length,1);assert.equal(m.skuRows[0].ordered,20);assert.equal(m.skuRows[0].remainingKnown,false);assert.equal(h.isHistoryOrder(m),false);
});
test('history Date means PO order_date, not created_at; invalid dates are excluded when bounded',()=>{
    const {models,h}=harness();const m=models(fixture());const q=query({dates:{createdFrom:'2026-11-01',createdTo:'2026-11-30'}});
    assert.equal(h.applyFilters(m,q).length,1);q.dates={createdFrom:'2026-12-01',createdTo:'2026-12-31'};assert.equal(h.applyFilters(m,q).length,0);
    for(const date of ['', '2026-02-30','invalid']){m[0].o.orderDate=date;assert.equal(h.applyFilters(m,q).length,0);}
});
test('Supplier/Category/Series/SKU filter whole orders, not row subsets',()=>{
    const {models,h}=harness();const raw=fixture();raw.purchase_order_lines.push({...raw.purchase_order_lines[0],purchase_order_line_id:'L2',sku:'SKU-B'});const m=models(raw);
    for(const [key,value] of [['supplier','Supplier A'],['category','Kitchen'],['series','Alpha']]){
        const q=query();q.filters[key]=[value];assert.equal(h.applyFilters(m,q)[0].skuRows.length,2);q.filters[key]=['not-matching'];assert.equal(h.applyFilters(m,q).length,0);
    }
    assert.equal(h.applyFilters(m,query({sku:'SKU-A'}))[0].skuRows.length,2);
});
test('all original date presets operate on independent history state',()=>{
    const {h}=harness();const before=JSON.stringify(h.polDateState);h.setOwner('history');h.setMainPage(4);
    for(const preset of ['today','yesterday','last-7-days','last-30-days','last-60-days','last-90-days','last-month','last-2-months','last-3-months','last-year']){
        h.polHandlePresetClick(preset);assert.equal(h.historyState.dates.tempDateRange.preset,preset);h.polApplyDateRange();assert.equal(JSON.stringify(h.polDateState),before);assert.equal(h.state().page,4);
    }
});
test('history shared renderer has ten columns, rowspans, escaped content and read-only link',()=>{
    const {models,h}=harness();const raw=fixture();raw.purchase_orders[0].po_no='<img onerror=alert(1)>';raw.purchase_order_lines.push({...raw.purchase_order_lines[0],purchase_order_line_id:'L2',sku:'SKU-B'});
    const out=h.renderPoGroup(models(raw)[0],{history:true});assert.equal((h.tableHeadHtml('ready').match(/<th/g)||[]).length,10);
    assert.match(out,/rowspan="2"/);assert.match(out,/&lt;img/);assert.doesNotMatch(out,/<img|polOpenOverview|polRunAction|polImport|polEdit/);assert.match(out,/polHistoryView\(this\)/);
});
test('history refresh/loading/error fail closed instead of exposing stale or broad-cache rows',()=>{
    const {models,h,element,context}=harness();models(fixture());h.historyState.open=true;h.setRead('READY');context.window.polHistorySearch();assert.match(element('pol-history-tbody').innerHTML,/PO-ONE/);
    h.setRead('LOADING');h.renderHistory();assert.doesNotMatch(element('pol-history-tbody').innerHTML,/PO-ONE/);
    h.setRead('FAILED');h.renderHistory();assert.match(element('pol-history-tbody').innerHTML,/read failed/);assert.doesNotMatch(element('pol-history-tbody').innerHTML,/PO-ONE/);
});
test('history uses its own pagination and reset does not touch main filters/date/tab/page',()=>{
    const {models,h,context,element}=harness();const raw=fixture();for(let i=2;i<=27;i++){raw.purchase_orders.push({...raw.purchase_orders[0],purchase_order_id:'P'+i,po_no:'PO-'+i});raw.purchase_order_lines.push({...raw.purchase_order_lines[0],purchase_order_id:'P'+i,purchase_order_line_id:'L'+i});}
    models(raw);h.setRead('READY');h.historyState.open=true;h.setMainPage(3);const before=serial(h.state());context.window.polHistorySearch();assert.equal(element('pol-history-pagination').hidden,false);
    context.window.polHistoryPage(2);assert.match(element('pol-history-pagination').innerHTML,/Page 2 of 2/);context.window.polHistoryReset();assert.deepEqual(serial(h.state()),before);
});

test('history has no result rows/meta until an explicit Search; Reset returns to unqueried',()=>{
    const {models,h,context,element}=harness();models(fixture());h.setRead('READY');h.historyState.open=true;
    h.renderHistory();assert.equal(element('pol-history-tbody').innerHTML,'');assert.equal(element('pol-history-meta').hidden,true);assert.equal(element('pol-history-results').hidden,true);
    context.window.polHistorySearch();assert.match(element('pol-history-tbody').innerHTML,/PO-ONE/);assert.equal(element('pol-history-results').hidden,false);
    context.window.polHistoryReset();assert.equal(h.historyState.appliedQuery,null);assert.equal(element('pol-history-tbody').innerHTML,'');assert.equal(element('pol-history-meta').hidden,true);
    context.window.polHistoryPage(2);assert.equal(element('pol-history-tbody').innerHTML,'');
});
test('multi-filter changes only update draft and invalidate all previous results',()=>{
    const {models,h,context,element}=harness();let onChange;
    context.window.KM.ui={multiFilter:{create(cfg){if(cfg.mount.id==='pol-h-supplier-mount')onChange=cfg.onChange;}}};
    models(fixture());h.setRead('READY');h.historyState.open=true;context.window.polHistorySearch();
    onChange(['Supplier A']);assert.deepEqual(serial(h.historyState.filters.supplier),['Supplier A']);
    assert.equal(h.historyState.appliedQuery,null);assert.equal(element('pol-history-tbody').innerHTML,'');assert.equal(element('pol-history-pagination').hidden,true);
    context.window.polHistorySearch();assert.match(element('pol-history-tbody').innerHTML,/PO-ONE/);
});
test('SKU input invalidates results, and date Apply never searches (including every preset)',()=>{
    const {models,h,context,element}=harness();models(fixture());h.setRead('READY');h.historyState.open=true;context.window.polHistorySearch();
    element('pol-h-sku').value='SKU-A';context.window.polHistoryDraftChanged();assert.equal(h.historyState.appliedQuery,null);assert.equal(element('pol-history-tbody').innerHTML,'');
    for(const preset of ['today','yesterday','last-7-days','last-30-days','last-60-days','last-90-days','last-month','last-2-months','last-3-months','last-year']){
        context.window.polHistorySearch();h.setOwner('history');h.polHandlePresetClick(preset);h.polApplyDateRange();
        assert.equal(h.historyState.appliedQuery,null);assert.equal(element('pol-history-tbody').innerHTML,'');
    }
});
test('pagination uses copied applied conditions rather than reading changed draft controls',()=>{
    const {models,h,context,element}=harness();const raw=fixture();for(let i=2;i<=27;i++){raw.purchase_orders.push({...raw.purchase_orders[0],purchase_order_id:'P'+i});raw.purchase_order_lines.push({...raw.purchase_order_lines[0],purchase_order_id:'P'+i,purchase_order_line_id:'L'+i});}
    models(raw);h.setRead('READY');h.historyState.open=true;h.historyState.filters.supplier=['Supplier A'];context.window.polHistorySearch();
    const applied=h.historyState.appliedQuery;h.historyState.filters.supplier.push('Other');h.historyState.dates.createdFrom='2099-01-01';element('pol-h-sku').value='NO-MATCH';
    context.window.polHistoryPage(2);assert.match(element('pol-history-pagination').innerHTML,/Page 2 of 2/);assert.match(element('pol-history-tbody').innerHTML,/PO-ONE/);
    assert.deepEqual(serial(applied),{filters:{supplier:['Supplier A'],category:[],series:[]},dates:{createdFrom:'',createdTo:''},sku:''});
});
test('portable main PO/KM PO display rules remain exactly unchanged',()=>{
    const {h}=harness();
    for(const [order,expected] of [[{kmPoNo:'KM-7',poNo:'ORIGINAL'},['KM-7','KM PO No']], [{kmPoNo:'--',poNo:'ORIGINAL'},['ORIGINAL','PO No']], [{purchaseOrderNo:'LEGACY'},['LEGACY','PO No']], [{purchaseOrderId:'ID'},['ID','PO ID']]]) {
        const n=h.poNumbers(order);assert.equal(n.primary,expected[0]);assert.equal(n.label,expected[1]);
    }
    assert.match(h.poOriginalHtml({kmPoNo:'KM-7',poNo:'<original>'}),/>&lt;original&gt;<\/span>/);
    assert.doesNotMatch(h.poOriginalHtml({kmPoNo:'KM-7',poNo:'<original>'}),/PO No:/);
    assert.equal(h.poOriginalHtml({poNo:'ORIGINAL'}),'');
    assert.match(source,/historyReset\(\);\s*document\.getElementById\('pol-history-close'\)\.focus\(\)/);
    assert.match(html,/oninput="polHistoryDraftChanged\(\)"/);
});
test('read sequence prevents an old workspace response replacing newer history',async()=>{
    const {h,context,dto}=harness();let first,second;
    context.window.KM.api={workspaceApiActive:()=>true,getWorkspace:()=>new Promise(resolve=>{if(!first)first=resolve;else second=resolve;})};
    const a=h._polRefresh_(),b=h._polRefresh_();const newer=fixture();newer.purchase_orders[0].po_no='NEW';second({success:true,data:dto(newer)});await b;first({success:true,data:dto(fixture())});await a;
    assert.equal(h.buildModels()[0].o.poNo,'NEW');
});
test('markup is isolated, accessible, and CSS contains hidden/mobile/contained-overflow rules',()=>{
    assert.match(html,/id="pol-history-dialog"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="pol-history-title"/);
    assert.match(html,/id="pol-history-overlay"[^>]*hidden/);assert.match(html,/Search History Order/);assert.match(html,/polOpenDateModal\('history'\)/);
    assert.match(html,/id="pol-history-close"[^>]*>[\s\S]*?&times;/);assert.doesNotMatch(html,/data-lucide/);
    assert.match(source,/event\.target === overlay/);assert.match(source,/event\.key === 'Escape'/);assert.match(source,/event\.key === 'Tab'/);assert.match(source,/historyReturnFocus\.focus/);
    assert.match(css,/pol-history-overlay\[hidden\]/);assert.match(css,/@media \(max-width: 680px\)/);assert.match(css,/overflow-x: auto/);
});
test('history fixes ten-column geometry and wraps long PO content without changing main-table CSS',()=>{
    assert.match(html,/<colgroup class="pol-history-columns">\s*(?:<col>){10}\s*<\/colgroup>/);
    assert.match(css,/\.pol-history-table-wrap \.pol-grouped-table \{ table-layout: fixed; width: 100%; min-width: 940px;/);
    assert.match(css,/\.pol-history-table-wrap \.pol-po-link \{\s*overflow-wrap: anywhere;\s*word-break: break-word;/);
    assert.match(css,/\.pol-history-table-wrap \.pol-cell--po \{ min-width: 0 !important;/);
});
