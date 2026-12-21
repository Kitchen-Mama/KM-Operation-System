'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const d=require('../web/data/architecture.js'),c=require('../web/data/tasks.js');
const view=id=>d.nodes.find(n=>n.id===id).presentation;
test('latest local handbook uses source display names without adding or deleting architecture identities',()=>{
  assert.equal(d.nodes.length,102);assert.equal(d.domainIds.length,7);assert.equal(d.updatedAt,'2026-12-21');
  const sites=['sites-km','sites-resus','sites-restw'].map(id=>view(id).state.filter(e=>e.sourceId==='liveNetworkNow').map(e=>e.text).join(' ')).join(' ');
  for(const name of ['KM Amazon','Shopify','Target Plus','EBay','Amazon'])assert(sites.includes(name),name);
  const overseas=view('overseas-warehouses').state.filter(e=>e.sourceId==='liveNetworkNow').map(e=>e.text).join(' ');
  for(const name of ['WINIT US','AMZLG&S INC','AMZLG&S_Like New','WINIT US USWC','KM AMZLG&S_Like New','KM AMZLG&S INC','KM WINIT','KM WINIT USWC','WINIT CA','WINIT UK','WINIT DE','WINIT AU'])assert(overseas.includes(name),name);
  assert(!overseas.includes('Amazon FBA ABE2'));assert.match(overseas,/425.*FBA/);
  const factories=view('suppliers').state.filter(e=>e.sourceId==='liveNetworkNow').map(e=>e.text).join(' ');assert.match(factories,/CN侑鑫、TW勝一/);
});
test('six formula scenarios are visible with separate fulfilment supplies and no implementation claim',()=>{
  for(const id of ['order-platform','order-self','platform-sales','platform-forecast','self-sales','self-forecast'])assert(view(id).state.some(e=>e.sourceId==='ownerCalculations'&&e.kind==='blueprint'));
  const p=view('order-platform').state[0].text,s=view('order-self').state[0].text;assert.match(p,/站點庫存＋站點On the way/);assert(!s.includes('站點庫存'));assert.match(s,/未來三個月Special Event/);
  assert.match(view('shipping-calculations').state.filter(e=>e.sourceId==='ownerCalculations').map(e=>e.text).join(' '),/18／30／45／90.*ETA Income/);
  assert.match(view('order-calculations').decisions[0].text,/原公司與跨公司同規則/);assert.match(view('surplus-allocation').decisions[0].text,/下月T3/);
  for(const id of ['order-calculations','surplus-allocation'])for(const e of view(id).decisions.filter(e=>e.sourceId==='timing'))assert.match(e.text,/歷史/);
  assert.equal(c.tasks.find(t=>t.id==='ONE-C-14').steps.find(s=>s.id==='timing-engine-parity').done,false);
  assert(view('shipping-calculations').state.some(e=>e.sourceId==='ownerCalculations'&&e.kind==='future'));
});
test('new local sources exist and formula document records exact Owner timing supersession',()=>{
  for(const key of ['liveNetworkNow','ownerCalculations'])assert(fs.existsSync(path.resolve(__dirname,'../web',d.sources[key].href.split('#')[0])));
  const rules=fs.readFileSync(path.resolve(__dirname,'../CALCULATION-RULES-20261221.md'),'utf8');for(const term of ['T2','T3','Target rule','18／30／45／90','30個日曆日','100%','Factory Stock','D-U07'])assert(rules.includes(term),term);
});
