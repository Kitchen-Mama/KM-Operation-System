'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname,'../..');
const base = process.env.PO_BASE_ROOT || root;
const read = name => fs.readFileSync(path.join(fs.existsSync(path.join(root,name)) ? root : base,name),'utf8');
const gs = 'assets/specs/active/apps-script/';
const merged=vm.runInNewContext(/var OP_GAP_MERGED_PRODUCTION_COLS_ = (\[[\s\S]*?\]);/.exec(read(gs+'43_api_v1_gap_materialization.gs'))[1]);
function host(options={}) {
  let writes=0, locked=false, expansions=0; const sheets={};
  for(const name of ['request_order_lines','purchase_order_lines','request_orders','purchase_orders','request_order_line_sources','order_planning_gap']) {
    if(options.missing===name)continue;
    const values=[['id','extra'],['business-row','unchanged']];
    if(options.ready && /^(request_order_lines|purchase_order_lines)$/.test(name)) values[0].push('supplier_expected_ready_date');
    if(name==='order_planning_gap'&&(options.ready||options.partial))values[0].push(...(options.ready?merged:merged.slice(0,3)));
    if(options.duplicate===name) values[0].push('id');
    let capacity=options.narrow?values[0].length:100;
    sheets[name]={values,getName:()=>name,getLastRow:()=>values.length,getLastColumn:()=>values[0].length,getMaxColumns:()=>capacity,
      insertColumnsAfter(col,n){assert(locked);assert.equal(col,capacity);assert(n>0);capacity+=n;expansions++;},
      getRange(row,col,nr,nc){return {getValues:()=>Array.from({length:nr},(_,r)=>Array.from({length:nc},(_,c)=>values[row+r-1]?.[col+c-1]??'')),
        setValues(v){assert(locked);assert.equal(row,1);assert.equal(nr,1);assert(col+nc-1<=capacity,'Out of grid');writes++;for(let c=0;c<nc;c++)values[0][col+c-1]=v[0][c];}};}};
  }
  const ss={getId:()=>options.wrongDb?'OTHER':'TEST',getSheetByName:name=>sheets[name]||null};
  const c=vm.createContext({console,JSON,Math,Date,Object,Array,Number,String,Error,
    Utilities:{getUuid:()=> 'TEST-HEADER-BACKUP'}, Logger:{log(){}},
    PRODUCTION_DB_SPREADSHEET_ID_:'TEST',RTR_PRODUCTION_PROFILE_:{environment:options.sandbox?'KM_SANDBOX':'KM_PRODUCTION'},
    rtrProductionTargetCheck_:()=>options.moduleMismatch?{code:'PRODUCTION_MODULE_MISMATCH'}:null,
    SpreadsheetApp:{getActiveSpreadsheet:()=>ss},LockService:{getScriptLock:()=>({tryLock(){if(options.busy)return false;locked=true;return true;},releaseLock(){locked=false;}})},
    REQUEST_ORDER_LINES_HEADERS_:['id','supplier_expected_ready_date'],PURCHASE_ORDER_LINES_HEADERS_:['id','supplier_expected_ready_date'],
    REQUEST_ORDERS_HEADERS_:['id'],PURCHASE_ORDERS_HEADERS_:['id'],REQUEST_ORDER_LINE_SOURCES_HEADERS_:['id'],OP_GAP_HEADERS_:['id'],OP_GAP_MERGED_PRODUCTION_COLS_:merged});
  vm.runInContext(read(gs+'90_generated_supply_planning_bundle.gs'),c);
  vm.runInContext(read(gs+'29_production_safety_adapter.gs'),c);
  vm.runInContext(read(gs+'95_po_main_install.gs'),c);
  return {c,sheets,writes:()=>writes,expansions:()=>expansions,locked:()=>locked};
}
test('PO read-only preflight reports missing schema without any writes',()=>{const h=host();const r=h.c.kmPoMainReadOnly20261209();assert.equal(r.schema_ready,false);assert.equal(h.writes(),0);});
test('explicit installer appends only date and 18 ledger/demand headers, preserves business rows, and is idempotent',()=>{
  const h=host();const before=JSON.stringify(Object.values(h.sheets).map(s=>s.values.slice(1)));
  const r=h.c.kmPoMainInstall20261209();assert.equal(r.installed,true);assert.equal(h.writes(),3);assert.equal(h.locked(),false);
  assert.deepEqual(h.sheets.order_planning_gap.values[0],['id','extra',...merged]);assert.equal(merged.length,18);
  assert.equal(JSON.stringify(Object.values(h.sheets).map(s=>s.values.slice(1))),before);
  assert.equal(h.c.kmPoMainReadOnly20261209().schema_ready,true);h.c.kmPoMainInstall20261209();assert.equal(h.writes(),3);
});
test('partial and already-ready schemas are additive and do not duplicate existing headers',()=>{
  for(const options of [{partial:true},{ready:true}]){const h=host(options);h.c.kmPoMainInstall20261209();assert.equal(h.c.kmPoMainReadOnly20261209().schema_ready,true);assert.deepEqual(h.sheets.order_planning_gap.values[0],['id','extra',...merged]);assert.equal(h.writes(),options.ready?0:3);}
});
test('tight Sheets grids expand only required blank columns under lock, then remain idempotent',()=>{
  const h=host({narrow:true});h.c.kmPoMainReadOnly20261209();assert.equal(h.expansions(),0);
  const before=JSON.stringify(Object.values(h.sheets).map(s=>s.values.slice(1)));h.c.kmPoMainInstall20261209();
  assert.equal(h.expansions(),3);assert.equal(h.writes(),3);assert.equal(JSON.stringify(Object.values(h.sheets).map(s=>s.values.slice(1))),before);
  h.c.kmPoMainInstall20261209();assert.equal(h.expansions(),3);assert.equal(h.writes(),3);
});
for(const options of [{wrongDb:true},{sandbox:true},{moduleMismatch:true},{duplicate:'purchase_order_lines'},{duplicate:'order_planning_gap'},{missing:'order_planning_gap'},{busy:true}])test('installer refuses unsafe preconditions zero-write '+JSON.stringify(options),()=>{
  const h=host(options);assert.throws(()=>h.c.kmPoMainInstall20261209());assert.equal(h.writes(),0);assert.equal(h.locked(),false);
});
