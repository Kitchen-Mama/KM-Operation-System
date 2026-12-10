'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),sandbox=path.resolve(process.argv[2]||'');
assert(process.argv[2],'Reviewed Sandbox worktree required');
const {extract}=require('../tests/fixtures/po-main-frontend-extract.cjs');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
let source=read('assets/js/pages/inventory-replenishment.js');
assert(!source.includes('function _irSiteOverseasProject_('),'Already promoted');
let view=fs.readFileSync(path.join(sandbox,'assets/tools/sandbox-overseas-detail-r16.js'),'utf8')
 .replace('// Sandbox presentation only.','// Warehouse allocation presentation only.')
 .replace('sync the Sandbox 42 GS','sync the 42 GS')
 .replace('Previous allocation policy. Sandbox GS update pending.','Previous allocation policy. GS update pending.');
const replace=(s,a,b)=>{assert(s.includes(a),'Missing source anchor: '+a.slice(0,70));return s.replace(a,b);};
source=replace(source,"var thirdPartyDisplay = (thirdPartyPlan.state === 'NO_ELIGIBLE_3PL') ? 'No 3PL'\n          : (thirdPartyPlan.state === 'MISSING_SNAPSHOT') ? 'No Data'\n          : (thirdPartyPlan.state === 'OK' || _tpBreakdown.hasRows) ? String(Math.round(_tpBreakdown.total).toLocaleString())\n          : '\u2014';".replaceAll('\n','\r\n'),
 'var siteOverseas = _irSiteOverseasAllocation_(mp.sku, _tpBreakdown);\r\n        var thirdPartyDisplay = siteOverseas.text;');
source=replace(source,'thirdPartyDetailHtml: _irRenderThirdPartyDetail(thirdPartyPlan),','thirdPartyDetailHtml: _irSiteOverseasDetail_(siteOverseas),');
source=replace(source,'thirdPartyTitle: _irThirdPartyTitle(thirdPartyPlan),','thirdPartyTitle: _irSiteOverseasReason_(siteOverseas.reason),');
source=replace(source,"L.overseasAllocation.version === 'DAILY_3PL_V1'","['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(L.overseasAllocation.version) !== -1");
source=replace(source,"indexOf('ALLOC=DAILY_3PL_V1')","indexOf('ALLOC=WAREHOUSE_STOCK_18D_FC_V1')");
source+='\n'+view;new vm.Script(source);fs.writeFileSync(path.join(root,'assets/js/pages/inventory-replenishment.js'),source);
let order=read('assets/js/pages/request-order.js');
order=order.replaceAll("env.meta.warehouseAllocationVersion !== 'DAILY_3PL_V1'","['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(env.meta.warehouseAllocationVersion) === -1")
 .replace("a.version !== 'DAILY_3PL_V1'","['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(a.version) === -1");
new vm.Script(order);fs.writeFileSync(path.join(root,'assets/js/pages/request-order.js'),order);
// The reviewed display tests execute the production functions, not a separate Sandbox copy.
let test=fs.readFileSync(path.join(sandbox,'assets/tests/sandbox-overseas-detail-r16.test.cjs'),'utf8');
const functions=extract(source,n=>n.startsWith('_irSiteOverseas'),()=>false).map(f=>f.text).join('\n');
assert.equal(functions.match(/function _irSiteOverseas/g).length,4);
test=test.replace("vm.runInContext(fs.readFileSync('assets/tools/sandbox-overseas-detail-r16.js','utf8'),c);", "const {extract}=require('./fixtures/po-main-frontend-extract.cjs');vm.runInContext('var _irSiteOverseasPhysical_={scope:null,bySku:{}};'+extract(fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8'),n=>n.startsWith('_irSiteOverseas'),()=>false).map(f=>f.text).join('\\n'),c);");
fs.writeFileSync(path.join(root,'assets/tests/overseas-stock-view-live-20261210.test.cjs'),test);
for(const name of ['overseas-stock-full-allocation-20261210.test.cjs'])fs.copyFileSync(path.join(sandbox,'assets/tests',name),path.join(root,'assets/tests',name));
let html=read('index.html');
html=html.replace(/((?:inventory-replenishment|request-order|supply-planning-daily-warehouse-allocation)\.js)\?v=[^"'\s]+/g,'$1?v=stock18fc-live-20261210');
html=html.replace('</head>','<link rel="stylesheet" href="assets/css/pages/warehouse-allocation.css?v=20261210"></head>');
fs.writeFileSync(path.join(root,'index.html'),html);
console.log('PROMOTED_REVIEWED_STOCK_VIEW no_sandbox_config_copied=true');
