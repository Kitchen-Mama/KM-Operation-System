'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {planPoCollectionRepair}=require('../tools/po-template-collection-repair.cjs');
const root=path.resolve(__dirname,'../..');
function fields(id='PO',offset=0){return [
  {placeholder:'LINE_ITEMS',field_type:'collection_item',data_scope:'line',data_source_table:'purchase_order_lines',data_source_path:'purchase_order_lines where purchase_order_id = current purchase_order_id',collection_key:'LINE_ITEMS'},
  {placeholder:'SKU',field_type:'collection_item',data_scope:'line',data_source_path:'purchase_order_lines.sku',collection_key:'LINE_ITEMS',required:true},
  {placeholder:'ORDERED_QTY',field_type:'collection_item',data_scope:'line',data_source_path:'purchase_order_lines.ordered_qty',collection_key:'LINE_ITEMS',format_rule:'#,##0',required:true},
  {placeholder:'Line No',field_type:'system',data_scope:'line',transform_rule:'row_number',collection_key:'LINE_ITEMS',format_rule:'#,##0'}
].map((r,i)=>({sheet_row:offset+i+2,field_id:id+'-'+i,template_id:id,document_type:'purchase_order',is_active:true,...r}));}
function context(){const c=vm.createContext({});for(const file of ['36_document_template_handlers.gs','39_document_runtime_service.gs'])vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script',file),'utf8'),c);return c;}
test('real PO mapper reproduces undefined collection; exact metadata correction preserves lines and row numbering',()=>{
 const c=context(),rows=fields(),model={header:{},lines:[{sku:'A',ordered_qty:1000},{sku:'B',ordered_qty:520}]};
 assert.equal(c.dgsPoMap_(model,rows).reason,'DOCUMENT_COLLECTION_UNDEFINED');
 const p=planPoCollectionRepair(rows);assert.equal(p.changes.length,1);assert.equal(p.changes[0].cell,'H2');
 const corrected=rows.map(r=>r.placeholder==='LINE_ITEMS'?{...r,field_type:'collection'}:r);
 const result=c.dgsPoMap_(model,corrected);assert.equal(result.reason,'');
 assert.deepEqual(JSON.parse(JSON.stringify(result.values.LINE_ITEMS)),[{SKU:'A',ORDERED_QTY:'1,000','Line No':'1'},{SKU:'B',ORDERED_QTY:'520','Line No':'2'}]);
 assert.equal(planPoCollectionRepair(corrected).changes.length,0);
});
test('planner repairs each PO independently and never touches Shipment configuration',()=>{
 const rows=[...fields('PO-A'),...fields('PO-B',20),{sheet_row:40,field_id:'SHIP',document_type:'shipment',placeholder:'LINE_ITEMS',field_type:'collection_item'}];
 const before=JSON.stringify(rows),p=planPoCollectionRepair(rows);assert.equal(p.templates,2);assert.equal(p.changes.length,2);assert.equal(JSON.stringify(rows),before);
});
test('ambiguous, unrelated or incomplete definitions refuse the whole repair plan',()=>{
 for(const edit of [r=>r.push({...r[0],sheet_row:80,field_id:'DUP'}),r=>r[0].collection_key='OTHER',r=>r[0].data_source_path='unrelated',r=>r.splice(1,1),r=>r[0].data_source_table='shipment_lines',r=>r[1].field_id=r[0].field_id]){
  const r=fields();edit(r);assert.throws(()=>planPoCollectionRepair(r));
 }
});
test('missing required line facts still block document generation after fixing its collection',()=>{
 const c=context(),rows=fields().map(r=>r.placeholder==='LINE_ITEMS'?{...r,field_type:'collection'}:r);
 assert.equal(c.dgsPoMap_({header:{},lines:[{ordered_qty:5}]},rows).reason,'DOCUMENT_REQUIRED_FIELD_MISSING');
});
