const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const data = require('../web/data/architecture.js');
const {sections} = require('../web/presentation-sections.js');

const view = id => sections(data.nodes.find(node => node.id === id));
const authority = /22-owner-decision-pack\.md#/;
const approvedSources = new Set([
  'scope', 'warehouse', 'roles', 'eta', 'design', 'kt', 'ownerPolicy', 'condition', 'a3',
  'timing', 'authorRead', 'rollback', 'identity', 'workingName', 'ownerVision', 'ownerProfit', 'du10', 'du12', 'ownerCalculations'
]);

test('backend language recommendation is visible, sourced and not an adopted business decision',()=>{const node=data.nodes.find(n=>n.id==='server'),out=view('server');assert.match(node.subtitle,/TypeScript.*Node\.js LTS.*PostgreSQL/);assert.match(out.overview,/Python/);assert(out.state.some(x=>x.sourceId==='serverStack'&&x.kind==='future'));assert(!out.decisions.some(x=>x.sourceId==='serverStack'));assert.match(data.sources.serverStack.href,/#dc-backend-stack-20261218$/);assert(out.state.some(x=>/不是正式交付/.test(x.text)));});

test('the original 34 identities and all additions define sourced presentations in seven principles', () => {
  const original = [
    'km', 'organization', 'sites', 'inventory', 'planning', 'shipping', 'governance', 'companies', 'kt',
    'roles', 'eu', 'platform', 'self', 'warehouse-account', 'condition', 'reservation', 'returns',
    'demand', 'gap', 'ai-plan', 'request-po', 'route', 'pricing', 'shipment', 'eta', 'data-contract',
    'environments', 'server', 'brand', 'supply-chain', 'owned-sites', 'overseas-warehouses',
    'receiving', 'factory-stock'
  ];
  for(const id of original)assert(data.nodes.some(n=>n.id===id));
  assert.equal(original.length,34);
  assert.deepEqual(data.nodes.filter(n=>n.parent==='km').map(n=>n.id).sort(),data.domainIds.slice().sort());
  for (const node of data.nodes) {
    const output = sections(node);
    assert.deepEqual(output, node.presentation, node.id);
    assert.deepEqual(Object.keys(output), ['overview', 'decisions', 'state', 'questions']);
    assert.ok(output.overview.trim(), node.id);
    assert.ok(output.state.length, node.id);
    for (const entry of [...output.decisions, ...output.state, ...output.questions]) {
      assert.ok(entry.text.trim());
      assert.ok(node.sourceIds.includes(entry.sourceId));
      assert.match(data.sources[entry.sourceId].href, /^[^:#?]+\.md#[\w-]+$/);
    }
    for (const entry of output.decisions) {
      assert.ok(approvedSources.has(entry.sourceId));
      assert.match(data.sources[entry.sourceId].href, entry.sourceId==='workingName'?/01-blueprint-and-responsibility\.md#bp-working-name/:entry.sourceId==='ownerCalculations'?/CALCULATION-RULES-20261221\.md#owner-calculations-20261221/:authority);
      assert.doesNotMatch(entry.text, /流程架構|已發布|已接通/);
    }
  }
});

test('legacy facts and status cannot manufacture an adopted decision', () => {
  const unsupported = {status:'confirmed', description:'old', facts:['old'], question:'old'};
  const empty = {overview:'', decisions:[], state:[], questions:[]};
  assert.deepEqual(sections(unsupported), empty);
  assert.deepEqual(sections(null), empty);
  for (const id of ['eu', 'ai-plan', 'route', 'environments', 'receiving']) {
    assert.deepEqual(view(id).decisions, [], id);
  }
  const result = view('shipment');
  const original = view('shipment');
  result.decisions[0].text = 'changed';
  result.state.pop();
  assert.deepEqual(view('shipment'), original);
});

test('workbook cell references are explicit and never promoted out of blueprint state', () => {
  const rows = new Set();
  for (const node of data.nodes) {
    const output = sections(node);
    assert.ok(![...output.decisions, ...output.questions].some(entry => entry.sourceId === 'workbook'));
    for (const entry of output.state) {
      assert.ok(entry.label.trim());
      if (entry.sourceId !== 'workbook') continue;
      assert.equal(entry.kind, 'blueprint');
      assert.equal(entry.label, 'Owner 藍圖說明／待與 Live 核對');
      assert.match(entry.text, /^流程架構 [A-E]/);
      const ref = entry.text.split('：', 1)[0];
      for (const range of ref.replace('流程架構 ', '').split('、')) {
        const [start, end = start] = range.split(':').map(cell => Number(cell.slice(1)));
        for (let row = start; row <= end; row++) rows.add(row);
      }
    }
  }
  for (const row of [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) assert.ok(rows.has(row), row);
  assert.match(view('roles').decisions.map(x => x.text).join(' '), /船務可 Confirm/);
  assert.match(view('roles').decisions.find(x => x.sourceId === 'ownerPolicy').text, /正式 RBAC 不因此泛化授權.*取消已核准單據/);
  assert.match(view('roles').state.find(x => x.sourceId === 'release23').text, /已發布 Draft 子 SKU 分期軟取消.*與已核准單據能否取消是兩回事/);
  assert.ok(!data.nodes.find(n => n.id === 'roles').facts.some(fact => fact.includes('刪除、取消')));
  assert.match(view('roles').state.find(x => x.sourceId === 'workbook').text, /E4:E5.*不取代船務 Confirm/);
  // C4 formulas live once, in the calculation node; fulfilment pages keep a one-line purpose and a link.
  const calc = view('shipping-calculations').state.map(x => x.text);
  assert.ok(calc.some(t => /^流程架構 C4：（原列於「平台倉履約」）.*Sales Driven.*Forecast Driven/.test(t)));
  assert.ok(calc.some(t => /^流程架構 C4：（原列於「海外倉自配送」）.*Sales Driven.*Forecast Driven.*不再加一份海外倉庫存/.test(t)));
  for (const id of ['platform', 'self', 'inventory', 'factory-stock', 'route', 'request-po']) {
    const texts = [...view(id).decisions, ...view(id).state].map(x => x.text).join(' ');
    assert.doesNotMatch(texts, /Sales Driven|Forecast Driven|max\(M\+2|18 天最低需求|公司間 FC 比例計算|按 FC 分配到站點/, id);
    assert.ok(view(id).state.some(x => x.sourceId === 'calculations' && x.kind === 'limit'), id);
  }
  const links = [['platform','shipping-calculations'],['self','shipping-calculations'],['inventory','overseas-allocation'],['inventory','factory-allocation'],['factory-stock','factory-allocation'],['route','overseas-allocation'],['request-po','order-calculations'],['request-po','surplus-allocation']];
  for (const [a, b] of links) assert.ok(data.relationships.some(r => r[0] === a && r[1] === b), a + '->' + b);
  assert.ok(view('overseas-allocation').state.some(x => /^流程架構 B4、C4：（原列於「配置與路線」）.*18 天最低需求/.test(x.text)));
  assert.equal(view('factory-allocation').state.filter(x => /^流程架構 B8:C8：（原列於/.test(x.text)).length, 2);
});

test('decided timings, implementation gaps, and publishing are not conflated', () => {
  const po = view('request-po');
  // The explicit 12-21 Owner answer supersedes timing; keep the older source traceable.
  const calc = view('order-calculations');
  assert.ok(!po.decisions.some(x => x.sourceId === 'timing'));
  const decision = calc.decisions.find(x => x.sourceId === 'timing');
  assert.match(decision.text, /歷史D-U07.*取代.*原公司T2、跨公司T3.*不再作現行/);
  assert.match(data.sources[decision.sourceId].href, /#du-07$/);
  assert.match(calc.decisions.find(e=>e.sourceId==='ownerCalculations').text,/原公司與跨公司同規則.*本月完工從T2、下月完工從T3/);
  assert.match(calc.state.find(x => x.text.startsWith('流程架構 C5：（原列於')).text, /原公司本月完工列 T2、下月完工列 T3.*原公司下月 T2.*差異.*不覆蓋 D-U07/);
  assert.ok(calc.state.some(x => x.sourceId === 'timing' && /Owner 未明確修訂前，以 D-U07 為準.*原公司 T2、跨公司剩餘 T3/.test(x.text)));
  assert.deepEqual(po.questions, []);
  assert.match(po.state.find(x => x.sourceId === 'release23').text, /^12-16 歷史紀錄：37f6661f.*發布證據.*7168d8ae 為未發布候選/);
  assert.match(po.state.find(x => x.sourceId === 'release25').text, /7168d8ae 已整合為 68880d65.*8ea7a351.*3bfe4fe6 發布/);
  assert.match(po.state.find(x => x.sourceId === 'release26').text, /c7c2755a/);
  for (const node of data.nodes) for (const entry of sections(node).state) {
    if (/未發布候選/.test(entry.text)) assert.match(entry.text, /歷史/, node.id);
  }
  assert.ok(data.nodes.find(n => n.id === 'roles').sourceIds.includes('draftRelease'));
  assert.ok(data.nodes.find(n => n.id === 'request-po').sourceIds.includes('draftRelease'));
  assert.match(view('factory-stock').state[0].text, /TW 只給 ResUS.*已定但未實作/);
  assert.match(view('eta').decisions[0].text, /46–60.*互斥.*不改缺口或 Total/);
  assert.ok(view('data-contract').decisions.some(x => x.sourceId === 'authorRead'));
  assert.ok(view('data-contract').decisions.some(x => x.sourceId === 'rollback'));
  assert.ok(view('roles').decisions.some(x => x.sourceId === 'identity'));
});

test('offline browser script exposes the same API without DOM or network globals', () => {
  const script = fs.readFileSync(require.resolve('../web/presentation-sections.js'), 'utf8');
  const context = vm.createContext({});
  vm.runInContext('globalThis.window = globalThis;', context);
  vm.runInContext(script, context);
  const node = data.nodes.find(n => n.id === 'factory-stock');
  assert.equal(JSON.stringify(context.window.KMNodePresentation.sections(node)), JSON.stringify(sections(node)));
});

// Minimal synthetic DOM: enough for node-details.js to build its fragment offline.
function renderSections(node) {
  const make = tag => ({tag, children: [], dataset: {}, attrs: {}, className: '', textContent: '',
    append(...items) { this.children.push(...items); }, setAttribute(k, v) { this.attrs[k] = v; }});
  const context = vm.createContext({});
  vm.runInContext('globalThis.window = globalThis;', context);
  context.document = {createElement: make, createDocumentFragment: () => make('#fragment')};
  vm.runInContext(fs.readFileSync(require.resolve('../web/presentation-sections.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(require.resolve('../web/node-details.js'), 'utf8'), context);
  const fragment = context.window.KMNodeDetails.render({...node,brandDocument:null,companyOrganization:null}, data.sources);
  return fragment.children.filter(c => c.tag === 'section' && c.dataset.section).map(s => ({key: s.dataset.section, title: s.children[0].textContent,
    kinds: [...s.children[1].children, ...(s.children[2] ? s.children[2].children[1].children : [])]
      .map(li => (li.children.find(c => c && c.dataset && c.dataset.kind) || {dataset: {}}).dataset.kind)}));
}

test('future directions render under their own heading, after the blueprint and before current state', () => {
  for (const node of data.nodes) {
    const groups = renderSections(node);
    const order = groups.map(g => g.key);
    assert.deepEqual(order, ['decisions', 'blueprint', 'future', 'state', 'questions'].filter(k => order.includes(k)), node.id);
    const state = groups.find(g => g.key === 'state');
    if (state) assert.ok(!state.kinds.includes('future') && !state.kinds.includes('blueprint'), node.id);
    const future = groups.find(g => g.key === 'future');
    if (future) { assert.equal(future.title, '未來方向'); assert.ok(future.kinds.every(k => k === 'future'), node.id); }
    const expected = sections(node).state.filter(e => e.kind === 'future').length;
    assert.equal(future ? future.kinds.length : 0, expected, node.id);
  }
  assert.ok(renderSections(data.nodes.find(n => n.id === 'intelligence')).some(g => g.key === 'future'));
});

test('content corrections: reading categories, supply network, roles E4/E5 and Agent B1/B4', () => {
  const km = view('km');
  assert.ok(km.decisions.some(x => x.sourceId === 'du10' && /閱讀分類.*不代表系統只能有七個模組/.test(x.text)));
  assert.match(data.sources.du10.href, /22-owner-decision-pack\.md#du-10$/);
  const supply = data.nodes.find(n => n.id === 'supply-chain');
  assert.equal(supply.subtitle, 'Factory · Outsourcing Supplier · Product Management');
  assert.doesNotMatch(supply.subtitle + supply.presentation.overview, /需求 · 工廠下單|連成一條能核對的流程/);
  assert.ok(data.relationships.some(r => r[0] === 'supply-chain' && r[1] === 'workflows'));
  const planning = data.nodes.find(n => n.id === 'planning');
  assert.equal(planning.label, '需求與缺口計算'); assert.equal(planning.subtitle, '需求 · 缺口 · 月份'); assert.equal(planning.parent, 'rules');
  const roleRows = view('roles').state.filter(x => x.sourceId === 'roleMap').map(x => x.text);
  assert.match(roleRows[0], /^E4 · 出貨：營運專員／船務／營運採購主管 Edit／Submit.*管理員另有匯入/);
  assert.match(roleRows[1], /^E5 · 下單：營運採購主管／採購 Edit／Submit；PM Add／Edit/);
  const agent = view('ai-agent').state.filter(x => x.sourceId === 'workbook').map(x => x.text);
  assert.ok(agent.some(t => t.startsWith('流程架構 B1：')));
  assert.ok(agent.some(t => /^流程架構 B4：.*90 天出貨需求.*不替換現在的 FC/.test(t)));
  assert.ok(view('workflows').state.some(x => /閉環目標.*01 §8\.1 主線另有審批、銷售／廣告／獲利與下一輪建議/.test(x.text)));
});

test('the seventh principle uses the handbook name in the page, README and blueprint', () => {
  const name = data.nodes.find(n => n.id === 'intelligence').label;
  assert.equal(name, '營運洞察、風險預警與 AI 協作');
  for (const file of ['../README.md', '../01-blueprint-and-responsibility.md']) assert.ok(fs.readFileSync(require.resolve(file), 'utf8').includes(name), file);
  assert.ok(fs.readFileSync(require.resolve('../web/explore.html'), 'utf8').includes('>' + name + '</option>'));
});

test('round 5c541d60: deferred source, date and current-vs-target corrections without new rules', () => {
  const texts = id => [...view(id).decisions, ...view(id).state, ...view(id).questions].map(x => x.text).join(' ');
  // F06: the Campaign sentence lives once, in the campaign workflow.
  assert.doesNotMatch(texts('demand'), /新增／監控 Campaign/);
  assert.ok(view('demand').state.some(x => x.kind === 'limit' && /活動建立、監控與 Review/.test(x.text)));
  assert.ok(view('campaign').state.some(x => /^流程架構 B5:B6：（原列於「需求與預測」）.*新增／監控 Campaign/.test(x.text)));
  // F07: factory PO Receive stays with production; receiving keeps destination receipt.
  assert.ok(!view('receiving').state.some(x => x.sourceId === 'workbook' && /PO Receive/.test(x.text)));
  assert.ok(view('receiving').state.some(x => x.sourceId === 'purchasePlaybook' && x.kind === 'limit' && /PO、生產與工廠收貨/.test(x.text)));
  assert.ok(view('production').state.some(x => /^流程架構 B5：.*Receive 增加工廠庫存/.test(x.text)));
  // F10 + F17: B10 master data moves to sku-management, which no longer claims current state.
  assert.ok(!view('data-contract').state.some(x => x.sourceId === 'workbook'));
  assert.ok(view('sku-management').state.some(x => /^流程架構 B10：（原列於「權威、紀錄與快照」）/.test(x.text)));
  assert.equal(data.nodes.find(n => n.id === 'sku-management').status, 'pending');
  for (const id of ['sites-km', 'sites-resus', 'sites-restw']) assert.match(data.nodes.find(n => n.id === id).subtitle, /2026-12-21/);
  // F15: engineering interpretations are limits, not Owner blueprint wording.
  for (const id of ['platform-sales', 'platform-forecast', 'self-sales', 'self-forecast']) {
    const blueprint = view(id).state.filter(x => x.kind === 'blueprint'&&x.sourceId!=='ownerCalculations').map(x => x.text).join(' ');
    assert.doesNotMatch(blueprint, /補零|90 天|重複計入/, id);
    assert.ok(view(id).state.some(x => x.kind === 'limit' && /不是原表原文.*不自行補零/.test(x.text)), id);
  }
  assert.ok(view('platform-forecast').state.some(x => x.kind === 'limit' && /90 天/.test(x.text)));
  assert.ok(view('order-self').state.some(x => x.kind === 'limit' && x.sourceId === 'purchasePlaybook' && /MOQ／整箱/.test(x.text)));
  assert.ok(!view('order-self').state.some(x => x.kind === 'blueprint' && /MOQ/.test(x.text)));
  // F18 / F19: dated history and static pin evidence.
  assert.match(view('owned-sites').state.find(x => x.sourceId === 'sites').text, /^12-17 主檔核對之前的歷史對照/);
  assert.match(view('factory-stock').state[0].text, /^【靜態 pin 證據，不是今日 Live 重驗】/);
  // F23: D-U12 and D-U08 cited with their status limits.
  assert.match(data.sources.du12.href, /#du-12$/); assert.match(data.sources.du08.href, /#du-08$/);
  assert.ok(view('global-monitor').decisions.some(x => x.sourceId === 'du12'));
  assert.ok(view('site-operations').state.some(x => x.sourceId === 'du12' && x.kind === 'future'));
  assert.ok(view('request-po').state.some(x => x.sourceId === 'du08' && x.kind === 'limit' && /不是 GS 全文比對.*未做業務驗收/.test(x.text)));
  // Release: 5c541d60 is the latest published app frontend; c7c2755a is history; the deck is not part of it.
  assert.match(data.sources.release28.href, /#release-5c541d60-20261217$/);
  const release = view('request-po').state.find(x => x.sourceId === 'release28').text;
  assert.match(release, /5c541d60.*前一基準 c7c2755a.*Codex 本機發布紀錄.*01_router／13_procurement_handlers.*不是 Live 業務驗收.*簡報也不在此發布內/);
  for (const node of data.nodes) for (const entry of sections(node).state) assert.doesNotMatch(entry.text, /目前已發布前端為 c7c2755a/, node.id);
  assert.match(view('request-po').state.find(x => x.sourceId === 'release27').text, /^12-17 晚（歷史）/);
  // Owner explicitly replaced this timing rule on 12-21; old evidence stays historical.
  assert.match(view('order-calculations').decisions.find(x => x.sourceId === 'timing').text,/歷史.*取代/);
  assert.match(view('order-calculations').decisions.find(x => x.sourceId === 'ownerCalculations').text,/原公司與跨公司同規則.*本月完工從T2、下月完工從T3/);
  // New relationships keep their endpoints and are unique (c9884669: a third reading-label element was added to every relationship).
  const added = [['demand','campaign'],['production','receiving'],['returns','receiving'],['returns','workflows'],['profitability','rules'],['profitability','site-operations'],['data-contract','sku-management'],['followup','ai-plan'],['shipping-calculations','route'],['factory-allocation','request-po'],['eta','shipment'],['approvals','shipping'],['approvals','request-po'],['suppliers','production'],['product-lines','sku-management'],['risk-monitor','followup'],['risk-monitor','eta'],['training','brand-culture'],['administration','roles']];
  for (const [a, b] of added) assert.ok(data.relationships.some(r => r.length === 3 && r[0] === a && r[1] === b && typeof r[2] === 'string' && r[2].length > 0), a + '->' + b);
  const keys = data.relationships.map(r => r.slice().sort().join('|'));
  assert.equal(new Set(keys).size, keys.length);
  // README states which views can jump from the 44-cell index, and that the index is not full inclusion.
  const readme = fs.readFileSync(require.resolve('../README.md'), 'utf8');
  assert.match(readme, /3D 側欄可逐組跳到對應節點，分類探索與畫布目前只列文字/);
  assert.match(readme, /原工作簿本輪未重讀，不等於原文已完整收錄/);
});
