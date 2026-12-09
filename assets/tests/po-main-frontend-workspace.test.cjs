'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const site = path.resolve(process.env.PO_RELEASE_ROOT || root);
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const contracts = require('./fixtures/po-main-frontend-contract.json');
const read = file => fs.readFileSync(path.join(site, file), 'utf8').replace(/\r\n/g, '\n');
const source = read('assets/js/pages/purchase-order-overview.js');
const api = read('assets/js/api/operation-system-db-api.js');
const plain = value => JSON.parse(JSON.stringify(value));
const forbidden = () => { throw new Error('Unexpected external call or business write'); };
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const tick = () => new Promise(resolve => setImmediate(resolve));

function el() {
    return {innerHTML:'',textContent:'',value:'',style:{},dataset:{},firstElementChild:null,
        querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},removeAttribute(){},
        classList:{add(){},remove(){},toggle(){}}};
}
function fixture() {
    return {purchaseOrders:[{raw:{purchase_order_id:'P1',po_no:'FACTORY-ORIGINAL-789',km_po_no:'KM226-000123',
        order_status:'issued',order_date:'2026-12-09',warehouse_id:'FACTORY',currency:'',total_amount:'',subtotal_amount:''}}],
        detailsByPurchaseOrderId:{P1:{lines:[{raw:{purchase_order_line_id:'L1',purchase_order_id:'P1',sku:'SKU-X',
            company:'KM',ordered_qty:40,completed_qty:0,shipped_qty:0,units_per_carton:40,carton_qty:1,unit_cost:'',line_amount:'',currency:''},remainingQty:0}]}},
        skuDetails:[],warehouses:[{warehouseId:'FACTORY',warehouseName:'Offline Factory'}]};
}
function page(options={}) {
    const events=[],alerts=[],elements=new Map(),storage=new Map();
    for(const id of ['po-groups','po-mode-note','po-po-select'])elements.set(id,el());
    const document={getElementById:id=>elements.get(id)||null,querySelectorAll:()=>[],addEventListener(){},
        createElement:el,body:{appendChild(node){elements.set(node.id,node);}}};
    const window={KM:{}};
    const c=vm.createContext({window,document,console,URL,Promise,setTimeout,clearTimeout,
        alert:message=>alerts.push(message),confirm:()=>true,fetch:forbidden,
        localStorage:{getItem:()=>null,setItem:forbidden},
        sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
    vm.runInContext(api,c);
    const db=window.KM.DB;
    Object.assign(db,{isScopedReadEligible:()=>true,envId:()=> 'production:offline',
        getPurchaseOrders:()=>[],getPurchaseOrderLines:()=>[],getSkuDetails:()=>[],getWarehouses:()=>[],
        updatePurchaseOrderStatus:payload=>{events.push(['write',payload]);return options.command?options.command(payload):Promise.resolve({});},
        updatePurchaseOrderHeader:forbidden,receivePurchaseOrderLines:forbidden});
    window.KM.api={workspaceApiActive:()=>true,getWorkspace:(kind,params)=>{
        events.push(['read',kind,params]);return options.read?options.read():Promise.resolve({success:true,data:fixture()});
    }};
    const hooks=`window.__po={buildModels,renderCard,renderToolbar,applyFilters,renderPaymentBlock,state,_poDateInfo_,
      _poBeginCmd,_poEndCmd,_poTrackRead_,_poInFlightCmds,_poNeedsReadback,_poUnknown_,_poRcvClass_,_poHeldReleasedBy_,
      _poRcvPending_,_poRcvHold_,_poNewOpId_,setModel(m){_poReadModel=m;}};`;
    vm.runInContext(source.replace(/\}\)\(\);\s*$/,hooks+'\n})();'),c);
    window.__po.setModel(db.adaptPurchaseOrderWorkspace(fixture()));
    return {h:window.__po,c,window,db,events,alerts,elements};
}

test('scoped main safety/numbering contracts survive the complete frontend port',()=>{
    for(const item of contracts.protected){
        const functions=extract(read(item.file).replace(/^    function /gm,'function '),name=>name===item.name,()=>false);
        assert.equal(functions.length,1,item.name);
        assert.equal(crypto.createHash('sha256').update(functions[0].text).digest('hex'),item.sha256,item.name);
    }
    for(const file of contracts.runtime_files.filter(file=>file.endsWith('.js')))new vm.Script(read(file),{filename:file});
});

test('actual API adapter renders backend KM226 plus original PO without client numbering',()=>{
    const {h,elements}=page(),models=h.buildModels(),html=h.renderCard(models[0],'in_production');
    assert.match(html,/KM PO No/);assert.match(html,/KM226-000123/);assert.match(html,/PO No: FACTORY-ORIGINAL-789/);
    assert.match(html,/overflow-wrap:anywhere/);
    h.renderToolbar(models);assert.match(elements.get('po-po-select').innerHTML,/KM PO No: KM226-000123 \| PO No: FACTORY-ORIGINAL-789/);
    h.state.po='P1';assert.equal(h.applyFilters(models).length,1);
    h.state.po='OTHER';assert.equal(h.applyFilters(models).length,0);
});

test('blank Phase1 money remains blank through actual normalizer and payment display',()=>{
    const {h}=page(),model=h.buildModels()[0];
    assert.equal(model.o.currency,'');assert.equal(model.o.totalAmount,'');
    const html=h.renderPaymentBlock(model);assert.doesNotMatch(html,/\bUSD\b|>0<|>0\.00</);
});

test('PO command lock covers every action on its card and not other POs',()=>{
    const {h}=page();assert.equal(h._poBeginCmd('P1:edit',null),true);
    assert.equal(h._poBeginCmd('P1:cancel',null),false);assert.equal(h._poBeginCmd('P1:receive',null),false);
    assert.equal(h._poBeginCmd('P2:edit',null),true);
});

test('PO lock is released only after the tracked authoritative readback settles',async()=>{
    const {h}=page(),readback=deferred();h._poBeginCmd('P1:edit',null);h._poTrackRead_(readback.promise);h._poEndCmd('P1:edit',null);
    await tick();assert.ok(h._poInFlightCmds['po:P1']);assert.equal(h._poBeginCmd('P1:cancel',null),false);
    readback.resolve(true);await tick();assert.equal(h._poInFlightCmds['po:P1'],undefined);
});

test('real Cancel dispatch once, retain lock through workspace read, and never broad reload',async()=>{
    const write=deferred(),readback=deferred(),r=page({command:()=>write.promise,read:()=>readback.promise});
    r.window.poCancel('P1');r.window.poCancel('P1');assert.equal(r.events.filter(x=>x[0]==='write').length,1);
    write.resolve({});await tick();assert.ok(r.h._poInFlightCmds['po:P1']);
    assert.equal(r.events.filter(x=>x[0]==='read').length,1);assert.equal(r.events[1][1],'purchaseOrder');
    readback.resolve({success:true,data:fixture()});await tick();assert.equal(r.h._poInFlightCmds['po:P1'],undefined);
});

test('unknown PO write triggers readback and next press reads only, never auto-replays',async()=>{
    const r=page();assert.equal(r.h._poUnknown_('P1',new TypeError('Failed to fetch'),'Update'),true);await tick();
    assert.equal(r.h._poNeedsReadback['po:P1'],true);assert.match(r.alerts[0],/MAY have been written/);
    assert.equal(r.h._poBeginCmd('P1:edit',null),false);await tick();
    assert.equal(r.h._poNeedsReadback['po:P1'],undefined);assert.equal(r.events.filter(x=>x[0]==='write').length,0);
    assert.equal(r.events.filter(x=>x[0]==='read').length,2);
});

test('answered PO refusal never becomes unknown or auto-retries',()=>{
    const r=page();assert.equal(r.h._poUnknown_('P1',{kmServerAnswered:true,zero_write:true},'Update'),false);
    assert.equal(r.events.length,0);
});

test('held receipt retains same key and quantities until outcome evidence permits release',()=>{
    const {h}=page(),op={key:'PORCV-OFFLINE',lines:[{purchase_order_line_id:'L1',receive_qty:40}]};
    h._poRcvHold_('P1',op);assert.deepEqual(plain(h._poRcvPending_('P1')),op);
    assert.equal(h._poHeldReleasedBy_({kmServerAnswered:true,code:'PO_RECEIPT_LOCK_BUSY',data:{zero_write:true}}),false);
    assert.equal(h._poHeldReleasedBy_({kmServerAnswered:true,code:'PO_RECEIPT_PRECONDITION_CHANGED',data:{receipt_key_recorded:false}}),true);
    assert.equal(h._poHeldReleasedBy_({kmServerAnswered:true,code:'PO_RECEIPT_REQUEST_IDENTITY_MISMATCH',data:{zero_write:true}}),false);
    assert.notEqual(h._poNewOpId_(),h._poNewOpId_());
});

test('receipt classifier keeps uncertain/partial outcomes held and gates proven non-posts',()=>{
    const {h}=page();assert.equal(h._poRcvClass_({}), 'NOANSWER');
    assert.equal(h._poRcvClass_({kmServerAnswered:true,code:'PO_RECEIPT_PARTIALLY_RECORDED'}),'HOLD');
    assert.equal(h._poRcvClass_({kmServerAnswered:true,code:'PO_RECEIPT_LINE_UNRESOLVED',data:{zero_write:true}}),'GATE');
});

test('Taipei date conversion and invalid calendar guard remain active',()=>{
    const {h}=page();assert.equal(h._poDateInfo_('2026-12-29T16:00:00.000Z').value,'2026-12-30');
    assert.equal(h._poDateInfo_('2026-02-30').invalid,true);
});
