const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const model = require('../web/model.js');
const data = require('../web/data/architecture.js');
const ids = new Set(data.nodes.map(n => n.id));
const note = (overrides = {}) => ({id: 'note-synthetic-1', nodeId: 'km', type: 'question', status: 'open',
  content: 'Synthetic discussion', author: 'Synthetic reviewer', decisionSource: '',
  createdAt: '2026-12-16T00:00:00.000Z', updatedAt: '2026-12-16T00:00:00.000Z', deletedAt: null, ...overrides});
const workspace = notes => ({...model.emptyWorkspace(data.version), notes});

test('seven reading principles retain old node identities and select receiving for the closure',()=>{
  assert.deepEqual(data.nodes.filter(n=>n.parent===data.rootId).map(n=>n.id).sort(),data.domainIds.slice().sort());
  assert.equal(data.domainIds.length,7);
  for(const id of ['organization','sites','inventory','planning','shipping','governance','companies','kt','roles','eu','platform','self','warehouse-account','condition','reservation','returns','demand','gap','ai-plan','request-po','route','pricing','shipment','eta','data-contract','environments','server','brand'])assert(ids.has(id),id);
  assert.equal(data.flow.at(-1),'receiving');assert.equal(data.nodes.find(n=>n.id==='receiving').status,'pending');
});

test('hierarchy expansion preserves original identities, coverage and the notes storage key',()=>{
  assert.equal(data.nodes.length,102);assert.equal(ids.size,102);
  const original=['km','organization','sites','inventory','planning','shipping','governance','companies','kt','roles','eu','platform','self','warehouse-account','condition','reservation','returns','demand','gap','ai-plan','request-po','route','pricing','shipment','eta','data-contract','environments','server','brand','supply-chain','owned-sites','overseas-warehouses','receiving','factory-stock'];
  assert.equal(original.length,34);for(const id of original)assert(ids.has(id),id);
  const cells=data.coverage.flatMap(r=>r.cells);assert.equal(cells.length,44);assert.equal(new Set(cells).size,44);
  assert.deepEqual(data.domainIds,['organization','rules','governance','workflows','sites','supply-chain','intelligence']);
  const app=fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8');
  assert(app.includes("const storageKey = 'universal-km.canvas.workspace.v1';"));
  assert.equal(model.SCHEMA,'UNIVERSAL_KM_NOTES_V1');assert.equal(model.emptyWorkspace(data.version).schema,'UNIVERSAL_KM_NOTES_V1');
  assert.deepEqual(Object.keys(note()).sort(),['author','content','createdAt','decisionSource','deletedAt','id','nodeId','status','type','updatedAt']);
  assert.deepEqual(Object.keys(model.validateNote(note(),ids)).sort(),Object.keys(note()).sort());
  assert(data.relationships.every(r=>Array.isArray(r)&&r.length===3&&ids.has(r[0])&&ids.has(r[1])&&typeof r[2]==='string'&&r[2].trim()===r[2]&&r[2].length>0&&r[2].length<=12),'relationships are [from,to,reading label] (c9884669 local preview)');
});
test('the reading-category line is visible in node data and the explorer page',()=>{
  const km=data.nodes.find(n=>n.id==='km');
  assert(km.presentation.decisions.some(x=>x.sourceId==='du10'&&x.text.includes('不代表系統只能有七個模組')));
  assert(km.sourceIds.includes('du10'));
  const html=fs.readFileSync(path.join(__dirname,'../web/explore.html'),'utf8');
  assert(html.includes('<span id="principles-note">七大項是閱讀分類，不是系統模組上限</span>'));
});

test('classification explorer is local-only and preserves note handling in the canonical canvas',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../web/explore.html'),'utf8');
  const js=fs.readFileSync(path.join(__dirname,'../web/explore.js'),'utf8');
  assert(html.includes("connect-src 'none'"));assert(!/fetch\s*\(|XMLHttpRequest|innerHTML|localStorage|sessionStorage/.test(js));
  assert(js.includes('index.html?node='));assert(fs.readFileSync(path.join(__dirname,'../web/app.js'),'utf8').includes('nodeMap.has(requestedNode)'));
});

test('architecture is a connected, acyclic funnel with unique IDs', () => {
  assert.equal(ids.size, data.nodes.length);
  assert.equal(data.nodes.filter(n => n.parent === null).length, 1);
  for (const node of data.nodes) {
    const seen = new Set(); let current = node;
    while (current) { assert.ok(!seen.has(current.id)); seen.add(current.id); current = current.parent ? data.nodes.find(n => n.id === current.parent) : null; }
    assert.ok(seen.has(data.rootId));
    assert.ok(node.sourceIds.length);
    for (const source of node.sourceIds) assert.ok(data.sources[source]);
  }
});
test('every source resolves to an existing canonical Markdown anchor', () => {
  for (const source of Object.values(data.sources)) {
    assert.ok(!/^(javascript:|data:|https?:)/i.test(source.href));
    const [file, anchor] = source.href.split('#');
    const resolved = path.resolve(__dirname, '../web', decodeURIComponent(file));
    assert.ok(fs.existsSync(resolved), source.label);
    const text=fs.readFileSync(resolved,'utf8');
    assert.ok(text.includes('id="' + anchor + '"') || anchor==='already-decided-not-asked-again'&&text.includes('## Already decided (not asked again)'), anchor);
  }
});
test('empty and populated workspaces round trip without changing the architecture', () => {
  assert.deepEqual(model.validateWorkspace(JSON.parse(JSON.stringify(workspace([note()]))), data), workspace([note()]));
  assert.deepEqual(model.validateWorkspace(workspace([]), data), workspace([]));
});
test('adopted notes require an explicit decision source', () => {
  assert.throws(() => model.validateNote(note({status: 'adopted'}), ids), /決策來源/);
  assert.equal(model.validateNote(note({status: 'adopted', decisionSource: 'Synthetic meeting section'}), ids).status, 'adopted');
});
test('unknown nodes, duplicate IDs and unsupported schemas are rejected', () => {
  assert.throws(() => model.validateWorkspace(workspace([note({nodeId: 'missing'})]), data), /未知節點/);
  assert.throws(() => model.validateWorkspace(workspace([note(), note()]), data), /重複/);
  assert.throws(() => model.validateWorkspace({...workspace([]), schema: 'OTHER'}, data), /不支援/);
});
test('unsafe values and oversized content are rejected', () => {
  for (const changes of [{content: ''}, {content: 'x'.repeat(4001)}, {author: ''}, {type: '__proto__'}, {status: 'approved-live'}, {id: '<script>'}, {createdAt: null}, {updatedAt: 'not-a-date'}]) {
    assert.throws(() => model.validateNote(note(changes), ids), JSON.stringify(changes).slice(0, 80));
  }
});
test('UTF-8 byte limit includes multi-byte notes and leaves export metadata room', () => {
  const notes = Array.from({length: 100}, (_, i) => note({id: 'note-' + i, content: '測'.repeat(4000)}));
  assert.throws(() => model.validateWorkspace(workspace(notes), data), /1 MB/);
  const valid = model.validateWorkspace(workspace([note({content: '測'.repeat(4000)})]), data);
  assert.ok(new TextEncoder().encode(JSON.stringify({...valid, exportedAt: new Date().toISOString()})).length < model.MAX_JSON_BYTES);
});
test('coordinates are finite, bounded and restricted to known nodes', () => {
  const base = workspace([]);
  assert.deepEqual(model.validateWorkspace({...base, positions: {'tree-km': {km: {x: 10, y: -20}}}}, data).positions, {'tree-km': {km: {x: 10, y: -20}}});
  for (const positions of [{'tree-km': {km: {x: Infinity, y: 0}}}, {'tree-km': {km: {x: 100001, y: 0}}}, {'tree-km': {missing: {x: 0, y: 0}}}, {unknown: {}}]) {
    assert.throws(() => model.validateWorkspace({...base, positions}, data));
  }
});
test('import preview identifies additions, exact matches and conflicts', () => {
  const local = workspace([note(), note({id: 'unchanged'})]);
  const incoming = workspace([note({content: 'Changed'}), note({id: 'unchanged'}), note({id: 'new-note'})]);
  const plan = model.importPlan(local, incoming);
  assert.equal(plan.added.length, 1); assert.equal(plan.same.length, 1); assert.equal(plan.conflicts.length, 1);
});
test('conflicts default to local and import never removes unrelated notes', () => {
  const local = workspace([note(), note({id: 'keep-me'})]);
  const incoming = workspace([note({content: 'Changed'}), note({id: 'new-note'})]);
  const result = model.mergeWorkspace(local, incoming, {}, false);
  assert.equal(result.notes.length, 3);
  assert.equal(result.notes.find(n => n.id === note().id).content, note().content);
  assert.equal(model.mergeWorkspace(local, incoming, {[note().id]: 'incoming'}, false).notes.find(n => n.id === note().id).content, 'Changed');
});
test('layout import is opt-in, revision advances, source version is not adopted', () => {
  const local = workspace([]);
  const incoming = {...workspace([]), architectureVersion: 'older', revision: 9, positions: {'tree-km': {km: {x: 4, y: 8}}}};
  assert.ok(model.importPlan(local, incoming).versionMismatch);
  const merged = model.mergeWorkspace(local, incoming, {}, false);
  assert.equal(merged.architectureVersion, data.version); assert.equal(merged.revision, 10); assert.deepEqual(merged.positions, {});
  assert.deepEqual(model.mergeWorkspace(local, incoming, {}, true).positions, incoming.positions);
});
test('archive tombstones survive round trips and are not silently resurrected by import', () => {
  const deleted = note({deletedAt: '2026-12-16T01:00:00.000Z'});
  const local = model.validateWorkspace(workspace([deleted]), data);
  const incoming = model.validateWorkspace(workspace([note()]), data);
  assert.equal(model.importPlan(local, incoming).conflicts.length, 1);
  assert.ok(model.mergeWorkspace(local, incoming, {}, false).notes[0].deletedAt);
});
test('funnel navigation survives a round trip and rejects unknown views', () => {
  const input = {...workspace([]), viewState: {mode: 'tree', rootId: 'planning', selectedId: 'ai-plan'}};
  assert.deepEqual(model.validateWorkspace(JSON.parse(JSON.stringify(input)), data).viewState, input.viewState);
  assert.throws(() => model.validateWorkspace({...input, viewState: {mode: 'execute-live', rootId: 'km', selectedId: 'km'}}, data), /視圖/);
  assert.throws(() => model.validateWorkspace({...input, viewState: {mode: 'tree', rootId: 'missing', selectedId: 'km'}}, data), /視圖/);
});
test('importing navigation is opt-in like importing layout', () => {
  const local = {...workspace([]), viewState: {mode: 'tree', rootId: 'km', selectedId: 'km'}};
  const incoming = {...workspace([]), viewState: {mode: 'flow', rootId: 'planning', selectedId: 'ai-plan'}};
  assert.deepEqual(model.mergeWorkspace(local, incoming, {}, false).viewState, local.viewState);
  assert.deepEqual(model.mergeWorkspace(local, incoming, {}, true).viewState, incoming.viewState);
});
test('search and status filters use domain text without changing the dataset', () => {
  assert.ok(model.searchNodes(data, 'Like New', '').some(n => n.id === 'condition'));
  assert.equal(model.searchNodes(data, 'no-such-node-synthetic', '').length, 0);
  assert.ok(model.searchNodes(data, '', 'pending').every(n => n.status === 'pending'));
  assert.equal(data.nodes.length, ids.size);
});
test('prototype keys are not carried into the validated workspace', () => {
  const parsed = JSON.parse(JSON.stringify(workspace([note()])).replace('"notes":', '"__proto__":{"polluted":true},"notes":'));
  const validated = model.validateWorkspace(parsed, data);
  assert.ok(!Object.hasOwn(validated, '__proto__')); assert.equal({}.polluted, undefined);
});
test('app has no live connectivity, inline handlers, external runtime or HTML interpolation', () => {
  const html = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  assert.match(html, /connect-src 'none'/);
  assert.ok(!/\son\w+=/.test(html));
  assert.ok(!/(fetch\s*\(|XMLHttpRequest|WebSocket|KM\.DB|innerHTML|insertAdjacentHTML)/.test(app));
  assert.ok(!/<script[^>]+src="https?:/.test(html));
});
test('offline libraries retain pinned versions, integrity and license files', () => {
  const root = path.resolve(__dirname, '../web/vendor');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.map(m => [m.name, m.version]), [['cytoscape', '3.33.1'], ['lucide', '0.468.0']]);
  for (const entry of manifest) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, entry.file))).digest('hex'), entry.sha256);
    assert.ok(fs.statSync(path.join(root, entry.name + '-LICENSE')).size > 50);
  }
});
test('canvas search and status filter see the dated site snapshots and the pending SKU master node',()=>{
  const dated=model.searchNodes(data,'2026-12-17 主檔唯讀快照','').map(n=>n.id).sort();
  assert.deepEqual(dated,['sites-km','sites-restw','sites-resus']);
  assert(model.searchNodes(data,'','pending').some(n=>n.id==='sku-management'));
  assert(!model.searchNodes(data,'','current').some(n=>n.id==='sku-management'));
  assert.equal(data.version,'2026-12-21.one-brand-4','Owner hierarchy update gets a new source version; note storage schema is unchanged');
});
