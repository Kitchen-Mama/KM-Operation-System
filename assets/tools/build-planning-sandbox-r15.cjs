'use strict';
// Derive from verified Sandbox bytes. Never import Production API/config/guards.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),sandbox=path.resolve(process.argv[2]||'');
assert(process.argv[2],'Sandbox root required');
const base=path.join(sandbox,'output/sandbox-uat-20261209-r14/frontend-overlay'),out=path.join(sandbox,'output/sandbox-uat-20261210-r15'),overlay=path.join(out,'frontend-overlay');
const {verify}=require(path.join(sandbox,'tmp/r17-native-20261204/serve-sandbox-r17.cjs'));
const {extract}=require(path.join(root,'assets/tests/fixtures/po-main-frontend-extract.cjs'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),verified=verify(base);
function copy(a,b){fs.mkdirSync(b,{recursive:true});for(const e of fs.readdirSync(a,{withFileTypes:true})){
 assert(!e.isSymbolicLink());const s=path.join(a,e.name),d=path.join(b,e.name);if(e.isDirectory())copy(s,d);else fs.copyFileSync(s,d);
}}
copy(base,overlay);
const site=path.join(overlay,'site'),read=rel=>fs.readFileSync(path.join(root,rel),'utf8'),names=new Set(verified.list.map(e=>e.name));
function put(rel,text){const f=path.join(site,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);names.add(rel);}
function merge(rel,functions){
 let target=fs.readFileSync(path.join(site,rel),'utf8');const incoming=extract(read(rel),n=>functions.includes(n),()=>false);
 assert.equal(incoming.length,functions.length);
 for(const f of incoming){const old=extract(target,n=>n===f.name,()=>false);assert(old.length<=1);
 target=old.length?target.slice(0,old[0].start)+f.text+target.slice(old[0].end):target+'\n'+f.text+'\n';}
 return target;
}
const ship='assets/js/pages/shipping-history.js';put(ship,merge(ship,['shWarehouseSearch','shWarehouseSearchKey','shWarehousePick']));
const ro='assets/js/pages/request-order.js';
let planning=merge(ro,['_roFulfillment_','_roSiteReader_','_roSiteInventoryCell_','_roRefreshSiteInventory_','_roAllocationPages_',
 '_roOverseasCell_','_roOverseasReason_','_roOverseasDetailHtml_','_roReadOverseasAllocation_','_roAutoOverseasAllocation_','_opMatToLine','_opRecoPatchCanonicalCells']);
planning+='\nvar _roSiteOnWayReader_ = null;\n';
const dollar=String.fromCharCode(36)+'{';
assert(planning.includes(dollar+'_roFmt(item.siteStock)}'));
planning=planning.replace(dollar+'_roFmt(item.siteStock)}',dollar+'_roSiteInventoryCell_(item)}');
planning=planning.replace('<div class="scroll-cell ro-group-start">'+dollar+'_roSiteInventoryCell_(item)}</div>',
 '<div class="scroll-cell ro-group-start" data-ro-site-stock="'+dollar+'_roEsc(_roOverseasKey_(item))}">'+dollar+'_roSiteInventoryCell_(item)}</div>');
planning=planning.replace('function handleRequestOrderSearch() {','function handleRequestOrderSearch() {\n  _roSiteOnWayReader_ = null;');
const footer=read(ro).split(/\r?\n/).find(line=>line.includes('if (recoOn) demandRows +='));
assert(footer); planning=planning.replace('  var cycleNote = recoOn ?',footer+'\n  var cycleNote = recoOn ?');
put(ro,planning);
for(const rel of ['assets/js/pages/request-order-draft.js','assets/js/core/shipment-on-way-display.js','assets/js/pages/purchase-order-overview.js'])put(rel,read(rel));
const api='assets/js/api/operation-system-db-api.js';let adapter=fs.readFileSync(path.join(site,api),'utf8');
adapter=adapter.replace("if (!json.success) throw new Error(json.error || 'Update request order line qty failed');",
 "if (!json.success) { var e = new Error(json.error || 'Update request order line qty failed'); e.kmServerAnswered = true; e.code = json.code || null; e.zero_write = json.zero_write === true; throw e; }");
const headerStart='window.KM.DB.updatePurchaseOrderHeader = async function(payload) {';
const oldStart=adapter.indexOf(headerStart),newStart=read(api).indexOf(headerStart);
assert(oldStart>=0&&newStart>=0&&adapter.includes('function _kmFetchBounded_'));
const oldEnd=adapter.indexOf('\n};',oldStart)+3,newEnd=read(api).indexOf('\n};',newStart)+3;
adapter=adapter.slice(0,oldStart)+read(api).slice(newStart,newEnd)+adapter.slice(oldEnd);
put(api,adapter);
const html='assets/html/pages/request-order.html';
put(html,fs.readFileSync(path.join(site,html),'utf8').replace('>Site Stock</div>',' title="Platform stock + shipment on the way">Site Inventory</div>')
 .replace('>3rd Party</div>',' title="Allocated overseas stock + allocated on the way">Overseas Inventory</div>'));
let index=fs.readFileSync(path.join(site,'index.html'),'utf8');
if(!index.includes('assets/js/core/shipment-on-way-display.js'))index=index.replace('</body>','<script src="assets/js/core/shipment-on-way-display.js?v=sandbox-uat15-20261210"></script></body>');
index=index.replace(/((?:request-order|request-order-draft|shipment-on-way-display|shipping-history|operation-system-db-api|purchase-order-overview)\.js)\?v=[^"'\s]+/g,'$1?v=sandbox-uat15-20261210');
put('index.html',index);
for(const rel of names)if(rel.endsWith('.js'))new vm.Script(fs.readFileSync(path.join(site,rel),'utf8'),{filename:rel});
for(const rel of ['sandbox-guard.js','sandbox-config.js','sandbox-runtime-config.js','assets/js/api/km-transport.js']) {
 if(fs.existsSync(path.join(base,'site',rel)))assert.equal(sha(fs.readFileSync(path.join(base,'site',rel))),sha(fs.readFileSync(path.join(site,rel))),rel);
}
// The Sandbox router and target identity remain owner-managed, not replaced.
const backend=path.join(out,'apps-script');fs.mkdirSync(backend,{recursive:true});
const ws='42_api_v1_recommendation_workspace.gs';
let sb=fs.readFileSync(path.join(sandbox,'output/sandbox-uat-20261209-r14/apps-script',ws),'utf8');
const old=extract(sb,n=>n==='recoWsDailyWarehouse_',()=>false)[0],fresh=extract(read('assets/specs/active/apps-script/'+ws),n=>n==='recoWsDailyWarehouse_',()=>false)[0];
assert(old&&fresh);sb=sb.slice(0,old.start)+fresh.text+sb.slice(old.end);new vm.Script(sb);fs.writeFileSync(path.join(backend,ws),sb);
for(const name of ['13_procurement_handlers.gs','43_api_v1_gap_materialization.gs','46_api_v1_gap_materialization_job.gs','56_api_v1_ai_plan_first_layer.gs','90_generated_supply_planning_bundle.gs'])
 fs.writeFileSync(path.join(backend,name),read('assets/specs/active/apps-script/'+name));
const manifest=[...names].map(n=>sha(fs.readFileSync(path.join(site,n)))+' *'+n).sort().join('\n')+'\n';
const report=JSON.parse(fs.readFileSync(path.join(base,'OVERLAY.json')));report.assembled_site.manifest_sha256=sha(manifest);
report.derived.guard_token+='-uat15-'+sha(manifest).slice(0,8);report.uat_r15={base:'R14',production_config_copied:false,business_writes:0,backend_deployed:false};
fs.writeFileSync(path.join(overlay,'SITE_SHA256SUMS.txt'),manifest);fs.writeFileSync(path.join(overlay,'OVERLAY.json'),JSON.stringify(report,null,2));
verify(overlay);console.log(JSON.stringify({out,verified_files:names.size,backend_deployed:false}));
