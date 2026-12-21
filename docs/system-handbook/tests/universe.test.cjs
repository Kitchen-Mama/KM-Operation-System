'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const data=require('../web/data/architecture.js'),model=require('../web/universe-model.js');
test('3D maps exactly the canonical node IDs without creating business entities',()=>{
 const layout=model.build(data);assert.deepEqual(layout.nodes.map(n=>n.id).sort(),data.nodes.map(n=>n.id).sort());
 assert.equal(new Set(layout.nodes.map(n=>n.position.join('|'))).size,layout.nodes.length);
 assert(layout.nodes.every(n=>n.position.length===3&&n.position.every(Number.isFinite)));
});
test('every non-root node maps to one of the seven domains, with canonical edges',()=>{
 assert.deepEqual(model.domains,data.domainIds);
 const layout=model.build(data),ids=new Set(data.nodes.map(n=>n.id));
 for(const n of layout.nodes)assert(n.id===data.rootId?n.domain===null:model.domains.includes(n.domain));
 assert(layout.edges.every(e=>ids.has(e.from)&&ids.has(e.to)));
 assert.equal(layout.edges.filter(e=>e.type==='hierarchy').length,data.nodes.length-1);
});
test('highlight contains only the selected node and directly connected entities',()=>{
 const layout=model.build(data),id='request-po';
 const expected=[id,...layout.edges.filter(e=>e.from===id||e.to===id).flatMap(e=>[e.from,e.to])];
 assert.deepEqual(layout.related(id).sort(),[...new Set(expected)].sort());
 assert(!layout.related(id).includes('kt'));
});
test('recursive child navigation follows only canonical parents; workflow links stay separate',()=>{
 const layout=model.build(data),flatten=(branches,parent)=>branches.flatMap(b=>[{id:b.id,parent},...flatten(b.children,b.id)]);
 const tree=flatten(layout.childTree(data.rootId),data.rootId),canonical=data.nodes.filter(n=>n.parent).map(({id,parent})=>({id,parent}));
 assert.deepEqual(tree.sort((a,b)=>a.id.localeCompare(b.id)),canonical.sort((a,b)=>a.id.localeCompare(b.id)));
 assert.deepEqual(layout.childTree('request-po'),[]);
 assert.deepEqual(layout.crosslinks('request-po'),['ai-plan','production']);
 assert(layout.references('profitability').includes('sku-management'));
 assert.deepEqual(layout.crosslinks(data.rootId),[]);
});
test('policy versus deployed limitation is explicit, not a silent rule rewrite',()=>{
 const factory=data.nodes.find(n=>n.id==='factory-stock');assert(factory.sourceIds.includes('ownerPolicy'));assert(!factory.sourceIds.includes('warehouse'));
 assert(factory.facts.some(f=>f.includes('待實作')));
 const request=data.nodes.find(n=>n.id==='request-po');assert(request.facts.some(f=>f.includes('不是跨 Series 單一交易')));assert(request.facts.some(f=>f.includes('不等於下 PO')));
});
test('the no-JavaScript domain fallback lists the seven principles in canonical order',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../web/explore.html'),'utf8');
 const select=html.match(/<select id="universe-domain"[^>]*>([\s\S]*?)<\/select>/)[1];
 const options=[...select.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(options,[['','全部架構'],...model.domains.map(id=>[id,data.nodes.find(n=>n.id===id).label])]);
 assert(layoutHasNewReferences());
 function layoutHasNewReferences(){const layout=model.build(data);return layout.references('platform').includes('shipping-calculations')&&layout.references('request-po').includes('order-calculations');}
});
test('all non-root branch labels use only the seven current root labels',()=>{
 const labels=model.domains.map(id=>data.nodes.find(n=>n.id===id).label);
 assert(data.nodes.filter(n=>n.parent).every(n=>labels.includes(n.branch)));
});

test('the provisional display name and 44-cell source coverage are explicit without changing technical identities',()=>{
 assert.equal(data.title,'Kitchen Mama ONE');assert.equal(data.workingName,true);assert.equal(data.rootId,'km');
 assert.equal(data.schema,'UNIVERSAL_KM_ARCHITECTURE_V1');
 const cells=data.coverage.flatMap(r=>r.cells);assert.equal(cells.length,44);assert.equal(new Set(cells).size,44);
 const expected=['A1','B1','A2','B2','B3','C3','D3','E3','A4','B4','C4','E4','A5','B5','C5','E5','A6','B6','E6','A7','B7','E7','A8','B8','C8','E8','A9','B9','E9','A10','B10','E10','A11','B11','E11','A12','B12','E12','A13','B13','E13','A14','B14','E14'];
 assert.deepEqual(cells.slice().sort(),expected.sort());
 for(const row of data.coverage){assert(row.summary);assert(row.nodes.every(id=>data.nodes.some(n=>n.id===id)));}
 assert(data.nodes.find(n=>n.id==='source-coverage').presentation.state.some(s=>s.text.includes('D3')));
});

test('review corrections separate Owner decisions, environment targets and frontend release evidence',()=>{
 assert(data.sources.a3.excerpt.includes('差異處理與工廠倉數量來源仍待 Owner 決定'));
 assert(!data.sources.a3.excerpt.includes('差異需保留與對帳'));
 assert(data.sources.env.excerpt.includes('目標：'));assert(data.sources.env.excerpt.includes('現況三環境不一致'));
 assert(data.nodes.find(n=>n.id==='factory-stock').description.startsWith('工廠不是海外倉'));
 const request=data.nodes.find(n=>n.id==='request-po');
 assert(request.sourceIds.includes('release21'));assert(request.sourceIds.includes('cooRelease'));
 assert(data.sources.cooRelease.excerpt.includes('c1c630fd'));assert(data.sources.cooRelease.excerpt.includes('不代表配給時點定調已實作'));
});

test('Universal KM index and planning nodes point to the agreed surplus design without claiming deployment',()=>{
 const href='../02-business-rules-and-workflows.md#wf-surplus-resolution-20261216';
 assert.equal(data.sources.surplusTiming.href,href);assert(data.sources.surplusTiming.excerpt.includes('尚未實作'));
 for(const id of ['planning','gap','request-po','factory-stock'])assert(data.nodes.find(n=>n.id===id).sourceIds.includes('surplusTiming'));
 assert(fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8').includes('href="'+href+'"'));
});
test('offline bundle has pinned engine, license and matching SHA-256',()=>{
 const root=path.join(__dirname,'../web/vendor'),m=JSON.parse(fs.readFileSync(path.join(root,'universe-manifest.json'),'utf8'));
 assert.equal(m.version,'0.180.0');assert.equal(m.builder,'0.25.11');assert.equal(m.license,'MIT');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,m.file))).digest('hex'),m.sha256);
 assert(fs.statSync(path.join(root,'three-LICENSE')).size>500);
});
test('3D is default, local-only, has complete keyboard alternative and fallback',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../web/explore.html'),'utf8'),js=fs.readFileSync(path.join(__dirname,'../web/universe-entry.js'),'utf8');
 assert(html.includes("connect-src 'none'"));assert(html.includes('id="mode-universe" aria-pressed="true"'));assert(html.includes('id="universe-node"'));
 assert(!/<script[^>]+src="https?:/.test(html));assert(!/\son\w+=/.test(html));
 assert(!/fetch\s*\(|XMLHttpRequest|WebSocket|KM\.DB|localStorage|sessionStorage|innerHTML|insertAdjacentHTML/.test(js));
 assert(js.includes('webglcontextlost'));assert(js.includes('ArrowRight'));assert(js.includes('prefers-reduced-motion'));assert(js.includes('dispose()'));
});
test('both views link to the local standards and load the same fixed-size type tokens',()=>{
 const read=file=>fs.readFileSync(path.join(__dirname,'../web',file),'utf8');
 for(const file of ['explore.html','index.html','standards.html']){
  const html=read(file);assert(html.includes('href="standards.html"'));assert(html.includes('href="typography.css"'));
 }
 const css=read('typography.css'),standards=read('standards.html');
 for(const [name,size] of Object.entries({h1:32,h2:24,h3:20,h4:18,h5:16,h6:14,subtitle:16,body:14,tag:12})){
  assert(css.includes(`--km-${name}: ${size}px;`));assert(standards.includes(`class="km-${name}`));
 }
});

test('round 5c541d60 relationships reach the 3D reference panel model in both directions',()=>{
 const layout=model.build(data);
 for(const [a,b] of [['receiving','production'],['receiving','returns'],['campaign','demand'],['sku-management','data-contract'],['sku-management','product-lines'],['eta','shipment'],['roles','administration'],['profitability','site-operations']]){
  assert(layout.references(a).includes(b),a+'->'+b);assert(layout.references(b).includes(a),b+'->'+a);
 }
 assert.equal(layout.edges.filter(e=>e.type==='reference').length,data.relationships.length);
 assert.equal(layout.edges.filter(e=>e.type==='hierarchy').length,data.nodes.length-1);
});
test('c9884669 relationship names: endpoints unchanged, one shared helper feeds the category view and the 3D side panel',()=>{
 // Exact endpoint list before naming (5c541d60 round, 19 original + 19 added); naming must not add, drop or reorder a link.
 const pairs='rules>shipping rules>request-po roles>approvals profitability>sku-management profitability>campaign ai-agent>tasks global-monitor>owned-sites logistics-partners>pricing receiving>inventory surplus-allocation>factory-stock supply-chain>workflows platform>shipping-calculations self>shipping-calculations inventory>overseas-allocation inventory>factory-allocation factory-stock>factory-allocation route>overseas-allocation request-po>order-calculations request-po>surplus-allocation demand>campaign production>receiving returns>receiving returns>workflows profitability>rules profitability>site-operations data-contract>sku-management followup>ai-plan shipping-calculations>route factory-allocation>request-po eta>shipment approvals>shipping approvals>request-po suppliers>production product-lines>sku-management risk-monitor>followup risk-monitor>eta training>brand-culture administration>roles'.split(' ').map(x=>x.split('>'));
 assert.deepEqual(data.relationships.map(r=>[r[0],r[1]]),pairs);
 assert.equal(data.relationships.length,38);
 const layout=model.build(data);
 assert.equal(model.relationName(data,'eta','shipment'),'在途顯示');assert.equal(model.relationName(data,'shipment','eta'),'在途顯示');
 assert.equal(model.relationName(data,'eta','km'),'','no name for a pair that is not a relationship');
 for(const [a,b,name] of data.relationships){
  assert.deepEqual(layout.referenceLinks(a).find(l=>l.id===b),{id:b,name},a+'->'+b);
  assert.deepEqual(layout.referenceLinks(b).find(l=>l.id===a),{id:a,name},b+'->'+a);
 }
 for(const id of data.nodes.map(n=>n.id))assert.deepEqual(layout.referenceLinks(id).map(l=>l.id),layout.references(id));
 assert(layout.edges.filter(e=>e.type==='reference').every(e=>e.name.length>0));
 // Older two-element data still builds (names are optional for the consumers).
 const legacy={...data,relationships:data.relationships.map(r=>[r[0],r[1]])};
 assert(model.build(legacy).referenceLinks('eta').every(l=>l.name===''));
 const explore=fs.readFileSync(path.join(__dirname,'../web/explore.js'),'utf8'),entry=fs.readFileSync(path.join(__dirname,'../web/universe-entry.js'),'utf8');
 assert(explore.includes('window.KMUniverseModel.relationName(data,a,b)')&&explore.includes("'relation-name'"));
 assert(entry.includes('layout.referenceLinks(selected)')&&entry.includes("'relation-name'"));
 const html=fs.readFileSync(path.join(__dirname,'../web/explore.html'),'utf8');
 const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1].split('?')[0]);
 assert(scripts.indexOf('universe-model.js')<scripts.indexOf('explore.js'),'the shared helper loads before the category view');
 // The rebuilt bundle carries the side-panel change.
 assert(fs.readFileSync(path.join(__dirname,'../web/vendor/universe.bundle.js'),'utf8').includes('referenceLinks'));
});
