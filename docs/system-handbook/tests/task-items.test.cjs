'use strict';
// v27 Item / Subitem layer, round-m diff integration, v26 migration, rollback and Ace Issue drafts (round n, 2026-12-22).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../web/task-model.js'),C=require('../web/data/tasks.js'),gate=require('./task-release-gate.cjs');
const H=C.hierarchy,root=path.resolve(__dirname,'../../..'),v26raw=fs.readFileSync(path.join(__dirname,'task-v26-sample.json'),'utf8'),v26=()=>M.parse(v26raw);
const delivery=require('../web/data/delivery-config.js'),linkRoot=delivery.mode==='portable'?path.resolve(__dirname,'..'):root;
const original61=JSON.parse(v26raw).tasks.map(t=>t.id).filter(id=>!id.startsWith('TASK-'));
const frozen=digest=>({...C,reviewPack:{...C.reviewPack,digest}});
const report=(extra={})=>({subitemId:'ONE-J-01',result:'FIX_THEN_CONTINUE',packDigest:'a'.repeat(64),scope:'DB structure / synthetic only',repro:'node verify-combined.cjs --expect-manifest-sha <digest>',evidence:'0035 receipt key; <script> stays literal',gaps:'RLS / Supabase not verified',ownerApproval:false,...extra});
const meta=a=>({revision:'r-'+Math.random(),at:'2026-12-22T00:00:00Z',actor:'test',action:a});

test('every one of the 61 stable IDs has exactly one primary Item and no ID was renumbered',()=>{
  assert.equal(original61.length,61);M.validateHierarchy(C);
  for(const id of original61){const s=H.subitems[id];assert(s,id);assert(H.items.some(i=>i.id===s.item),id);}
  assert.equal(Object.keys(H.subitems).length,C.tasks.length);assert.equal(new Set(C.tasks.map(t=>t.id)).size,C.tasks.length);
  const added=C.tasks.map(t=>t.id).filter(id=>!original61.includes(id));assert.deepEqual(added.sort(),H.added.map(a=>a.id).sort());
  for(const a of H.added){assert(a.reason.length>20);assert.equal(H.subitems[a.id].item,a.item);}
  for(const n of H.notAdded){assert(!C.tasks.some(t=>t.id===n.id),n.id);const t=C.tasks.find(t=>t.id===n.coveredBy);for(const step of n.steps)assert(t.steps.some(s=>s.id===step),step);}
  for(const id of ['I-SKU-SCOPE','I-SKU-CONTRACT','I-SKU-BUILD','I-SKU-ACCEPT'])assert(H.items.find(i=>i.id===id&&!i.queue),id);
  assert(H.items.filter(i=>i.queue).length>=2);assert.equal(H.subitems['ONE-C-14'].item,'Q-GS-PORT');assert.equal(H.subitems['P2-SHIP-CLIENT-CONTRACT'].item,'Q-P2-WIRING');
});
test('one executing Owner per Subitem, four display names, no joint owner, separate reviewer and next handler',()=>{
  assert.deepEqual(Object.values(H.roles).map(r=>r.name),['Claude','Codex','我','Ace']);assert.equal(H.roles['role.ace'].githubAccess,'未驗證');
  for(const[id,s]of Object.entries(H.subitems)){assert.equal(typeof s.executor,'string',id);assert(M.ROLE_IDS.includes(s.executor),id);assert(!s.reviewers.includes(s.executor),id);assert(M.ACTION_TYPES.includes(s.type),id);assert(s.goal&&s.action,id);}
  assert(!JSON.stringify(H).includes('joint'));assert(Object.values(H.subitems).every(s=>typeof s.executor==='string'&&M.ROLE_IDS.includes(s.executor)));
  const bad={...C,hierarchy:{...H,subitems:{...H.subitems,'ONE-C-03':{...H.subitems['ONE-C-03'],executor:['role.claude','role.codex']}}}};assert.throws(()=>M.validateHierarchy(bad),/SINGLE_EXECUTOR_REQUIRED/);
  const ownerless={...C,hierarchy:{...H,subitems:{...H.subitems,'ONE-C-03':{...H.subitems['ONE-C-03'],ownerAction:'today'}}}};assert.throws(()=>M.validateHierarchy(ownerless),/OWNER_ACTION_NOT_OWNER/);
  assert.equal(H.subitems['ONE-J-01'].executor,'role.ace');assert.equal(H.subitems['N-PUBLISH-CANDIDATE'].executor,'role.codex');assert.equal(H.subitems['ONE-C-20'].executor,'role.owner');
  const s=M.initial(C);assert.equal(M.displayTitle(C,{id:'ONE-J-01',title:'安排週一工程師協助驗收檢查點'}),C.tasks.find(t=>t.id==='ONE-J-01').title);assert.equal(M.displayTitle(C,{id:'ONE-O-06',title:'我的標題'}),'我的標題');
  assert(!C.tasks.some(t=>/週一/.test(t.title)));assert.match(s.tasks.find(t=>t.id==='ONE-J-01').description,/不是正式交付/);
});
test('Owner pending counts only real Owner actions and keeps permission back-fill apart from DB business check',()=>{
  const s=M.initial(C);assert.deepEqual(M.ownerPending(s,C,'today').map(t=>t.id).sort(),['ONE-C-20','SKU-PERMISSION']);
  for(const id of ['P2-LOCAL-DB','P2-LOCAL-TS','ONE-C-09'])assert.equal(H.subitems[id].ownerAction,false,id);
  assert.equal(H.subitems['ONE-C-20'].item,'I-PERMISSION');assert.equal(H.subitems['ONE-C-06'].item,'I-REVIEW-PACK');
  assert.match(H.subitems['ONE-C-06'].scope,/不要求執行SQL或簽技術正確性/);assert.match(H.subitems['ONE-C-20'].scope,/與DB業務核對分開/);
  const books=H.subitems['ONE-C-20'].links.filter(l=>l.noStat);assert(books.some(l=>l.path==='outputs/phase2-owner-events-workbook-20261222/互動事件_角色權限回填_中文修正版.xlsx'));assert(books.some(l=>l.path==='outputs/phase2-normal-event-20261222/permissions/互動事件_角色權限_來源初填待驗收.xlsx'));assert.match(H.subitems['ONE-C-20'].report,/不是已核准/);
  assert(H.subitems['ONE-C-06'].links.some(l=>l.path===C.reviewPack.ownerTables));
});
test('Items and Subitems are counted separately and a parent never completes while Owner or Ace acceptance is open',()=>{
  let s=M.initial(C);const ov=M.overview(s,C);assert.equal(ov.items.total,H.items.length);assert.equal(ov.subitems.total,C.tasks.length);
  // force every engineering child of I-REVIEW-PACK done; Owner and Ace acceptance still open
  const pack=s.tasks.filter(t=>M.itemOf(C,t)==='I-REVIEW-PACK');for(const t of pack){if(['ONE-C-06','ONE-J-01'].includes(t.id))continue;t.steps.forEach(x=>x.done=true);t.status='done';t.blocker='';t.dependsOn=[];}
  const p=M.itemProgress(s,C,'I-REVIEW-PACK');assert.equal(p.complete,false);assert.deepEqual(p.pendingAcceptance.map(a=>a.role).sort(),['role.ace','role.owner']);
  for(const id of ['ONE-C-06','ONE-J-01']){const t=s.tasks.find(t=>t.id===id);t.steps.forEach(x=>x.done=true);t.status='done';t.blocker='';t.dependsOn=[];}
  assert.equal(M.itemProgress(s,C,'I-REVIEW-PACK').complete,true);
  const archivedAce=M.copy(s);archivedAce.tasks.find(t=>t.id==='ONE-J-01').archived=true;assert.equal(M.itemProgress(archivedAce,C,'I-REVIEW-PACK').complete,false);
  const fresh=M.initial(C);assert.equal(fresh.tasks.find(t=>t.id==='ONE-J-01').steps.some(x=>x.done),false);for(const id of ['ONE-C-06','ONE-C-20'])assert.equal(fresh.tasks.find(t=>t.id===id).steps.find(x=>x.id==='owner-confirm').done,false);
});
test('round-m candidate diffs are integrated by stable ID without rolling back or ticking confirmations',()=>{
  const get=id=>C.tasks.find(t=>t.id===id),step=(id,s)=>get(id).steps.find(x=>x.id===s);
  const expected={'ONE-C-14':{'calc-timing-ts-authority':true,'calc-coverage-regressions':true,'calc-coverage-table-review':false,'calc-timing-gs-candidate':false},'P2-SHIP-CLIENT-CONTRACT':{'plan-card-read-route':true,'actor-race-two-connections':true,'neutral-existence-contract':true,'timing-side-channel':false,'unwired-formal-buttons-visible':false},'ONE-C-16':{'source-gate-defaults-evidence':true,'portable-combined-pack':true},'ONE-C-17':{'l-sync-t3-klm':true,'fe-376-list-missing':false},'ONE-C-04':{'link-status-offline-alias':false}};
  let n=0;for(const[id,steps]of Object.entries(expected))for(const[s,done]of Object.entries(steps)){assert.equal(step(id,s).done,done,id+'/'+s);n++;}assert.equal(n,14);
  for(const id of Object.keys(expected))assert.notEqual(get(id).status,'done',id);
  assert.notEqual(C.version,'one-tasks-20261221-v25');assert.match(C.version,/v29/);
  for(const id of ['ONE-C-06','ONE-C-20'])assert.equal(step(id,'owner-confirm').done,false);assert.equal(step('ONE-C-15','owner-confirm').done,false);assert.equal(step('P2-AUTH-DATA-PROFILE','owner-data-authorization').done,false);
  for(const id of ['timing-engine-parity','calc-coverage-table-review'])assert.equal(step('ONE-C-14',id).done,false);
});
test('v26 personal workspace migrates to v27 by stable ID, re-runs without duplicates and keeps every personal field',()=>{
  const old=v26(),before=JSON.stringify(old),a=M.migrate(old,C,'mig-1');assert.equal(JSON.stringify(old),before);
  const s=a.state;assert.equal(s.catalogVersion,C.version);assert.equal(new Set(s.tasks.map(t=>t.id)).size,s.tasks.length);assert.equal(s.tasks.length,C.tasks.length+1);
  for(const t of old.tasks)assert(s.tasks.some(x=>x.id===t.id),t.id);
  assert.deepEqual(s.notes,old.notes);assert.deepEqual(s.audit,old.audit);
  assert.equal(s.tasks.find(t=>t.id==='ONE-O-06').title,'我改過的歧義marker標題');assert.equal(s.tasks.find(t=>t.id==='ONE-O-03').steps.find(x=>x.id==='s1').done,true);
  assert.equal(s.tasks.find(t=>t.id==='ONE-C-19').archived,true);assert.equal(s.tasks.find(t=>t.id==='ONE-C-06').handoff.acknowledged,true);assert(s.tasks.some(t=>t.id==='TASK-v26-custom'));
  const c14=s.tasks.find(t=>t.id==='ONE-C-14');assert.equal(c14.steps.find(x=>x.id==='timing-engine-parity').done,true);assert(c14.steps.some(x=>x.id==='calc-timing-ts-authority'));
  const ship=s.tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT');assert.equal(ship.steps.find(x=>x.id==='plan-card-read-route').done,false,'kept personal step is not overwritten');assert(ship.steps.some(x=>x.id==='timing-side-channel'));
  assert.deepEqual(a.stepsAdded.map(x=>x.id).sort(),['ONE-C-14','P2-SHIP-CLIENT-CONTRACT']);assert.deepEqual(a.added.sort(),H.added.map(x=>x.id).sort());
  assert.equal(s.tasks.find(t=>t.id==='ONE-J-01').title,C.tasks.find(t=>t.id==='ONE-J-01').title);
  const b=M.migrate(s,C,'mig-2');assert.equal(JSON.stringify(b.state.tasks),JSON.stringify(s.tasks));assert.equal(b.added.length+b.updated.length+b.stepsAdded.length,0);assert.deepEqual(b.state.notes,s.notes);
});
test('a completed personal task is never reopened by added catalog steps',()=>{
  let old=v26();const t=old.tasks.find(t=>t.id==='ONE-C-04');t.steps.forEach(x=>x.done=true);t.status='done';t.blocker='';t.dependsOn=[];old.audit.push({at:'2026-12-21',actor:'local-user',action:'標記完成',taskId:'ONE-C-04'});old=M.validate(old);
  const a=M.migrate(old,C,'mig-done');assert.equal(a.state.tasks.find(t=>t.id==='ONE-C-04').status,'done');assert(a.stepsSkipped.some(x=>x.id==='ONE-C-04'));assert(!a.state.tasks.find(t=>t.id==='ONE-C-04').steps.some(x=>x.id==='link-status-offline-alias'));
});
test('rollback restores the exact v26 workspace and v26 still validates the migrated workspace',()=>{
  const old=v26(),record={raw:v26raw,target:C.version};assert.equal(M.rollbackRaw(record),v26raw);assert.throws(()=>M.rollbackRaw({}),/NO_BACKUP/);
  const migrated=M.migrate(old,C,'mig-r').state;for(const t of migrated.tasks){assert(['owner','claude'].includes(t.owner));assert(t.participants===undefined||['owner','claude','joint'].includes(t.participants));}
  assert(!('hierarchy' in migrated));assert(M.PRIOR_VERSION.test('one-tasks-20261221-v26'));assert(M.PRIOR_VERSION.test(C.version));
  assert(!/^one-tasks-(?:\d{8}(?:-v\d+)?|v\d+)$/.test(C.version),'a v26 page must not auto-downgrade a v27 workspace');
});
test('Ace Issue draft binds task, Item, pack version and digest; refuses unfrozen pack, wrong version and foreign destinations',()=>{
  const repo={repository:'Kitchen-Mama/KM-Operation-System'};
  const U={...C,reviewPack:{...C.reviewPack,digest:'__FILL_R3_COMBINED_MANIFEST_SHA256__',pending:true}};assert.equal(M.packFrozen(U.reviewPack),false);assert.throws(()=>M.aceIssue(repo,U,report()),/PACK_NOT_FROZEN/);
  const F=frozen('a'.repeat(64)),out=M.aceIssue(repo,F,report()),u=new URL(out.url);assert.equal(u.origin,'https://github.com');assert.equal(u.pathname,'/Kitchen-Mama/KM-Operation-System/issues/new');
  const body=u.searchParams.get('body');for(const re of [/TASK:ONE-J-01/,/ITEM:I-REVIEW-PACK/,/PACK:km-db-candidate-r3/,/DIGEST:a{64}/,/RESULT:FIX_THEN_CONTINUE/,/## Reproduction/,/## Gaps/,/not Owner approval/])assert.match(body,re);assert.equal(out.mismatch,false);
  assert.throws(()=>M.aceIssue(repo,F,report({packDigest:'b'.repeat(64)})),/VERSION_MISMATCH/);const mm=M.aceIssue(repo,F,report({packDigest:'b'.repeat(64),allowMismatch:true}));assert(mm.mismatch);assert.match(mm.title,/VERSION-MISMATCH/);
  assert.throws(()=>M.aceIssue({repository:'https://example.invalid/x'},F,report()),/INVALID_REPOSITORY/);assert.throws(()=>M.aceIssue({},F,report()),/INVALID_REPOSITORY/);
  assert.throws(()=>M.aceIssue(repo,F,report({result:'PASS'})),/INVALID_RESULT/);assert.throws(()=>M.aceIssue(repo,F,report({ownerApproval:true})),/NOT_OWNER_APPROVAL/);assert.throws(()=>M.aceIssue(repo,F,report({subitemId:'ONE-C-20'})),/REPORT_NOT_AVAILABLE/);
  assert.equal(M.aceIssueLink(repo,'https://github.com/Kitchen-Mama/KM-Operation-System/issues/12'),'https://github.com/Kitchen-Mama/KM-Operation-System/issues/12');assert.throws(()=>M.aceIssueLink(repo,'https://github.com/other/repo/issues/1'),/INVALID_ISSUE_LINK/);
  const store=M.aceReports(null);assert.deepEqual(store.reports,[]);assert.throws(()=>M.aceReports(JSON.stringify({format:'KM_ACE_REPORTS_V1',reports:[{id:'A1',subitemId:'ONE-J-01',result:'CONTINUE',packDigest:'a'.repeat(64),mismatch:false,at:'x',packVersion:'r3',handbookStatus:'已通過'}]})),/INVALID_REPORT_STORE/);
  const src=fs.readFileSync(path.join(__dirname,'../web/tasks.js'),'utf8')+fs.readFileSync(path.join(__dirname,'../web/task-model.js'),'utf8');assert(!/fetch\(|XMLHttpRequest|api\.github\.com|[Tt]oken\s*[:=]/.test(src));
});
test('integrator constant holds the built r3 digest and the release gate refuses a placeholder',()=>{
  const data=fs.readFileSync(path.join(__dirname,'../web/data/tasks.js'),'utf8');assert.equal((data.match(/__FILL_R3_COMBINED_MANIFEST_SHA256__/g)||[]).length,0);assert.match(data,/const INTEGRATOR_FILL_REVIEW_PACK=/);
  assert.equal(C.reviewPack.digest,'ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5');assert.equal(C.reviewPack.pending,false);assert.equal(M.packFrozen(C.reviewPack),true);assert.deepEqual(gate.check(C,root).filter(p=>p.startsWith('REVIEW_PACK_')),[]);
  assert.equal(C.reviewPack.path,'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3');assert.equal(C.reviewPack.ownerTables,'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3/owner/');
  const unfilled={...C,reviewPack:{...C.reviewPack,digest:'__FILL_R3_COMBINED_MANIFEST_SHA256__',pending:true}};const problems=gate.check(unfilled,root);assert(problems.some(p=>p.startsWith('REVIEW_PACK_DIGEST_PLACEHOLDER')));
  const filled={...C,reviewPack:{...C.reviewPack,digest:'c'.repeat(64),pending:false}};assert(!gate.check(filled,root).some(p=>p.startsWith('REVIEW_PACK_')));
});
test('non-pending links resolve to real files and nothing points outside the repository',()=>{
  for(const[id,s]of Object.entries(H.subitems))for(const l of s.links){assert(!l.path.includes('..')&&!/^[a-z]+:/i.test(l.path),id);if(l.noStat||l.pending)continue;const target=(delivery.references[l.path]||l.path).split('#')[0];assert(fs.existsSync(path.join(linkRoot,target)),id+' '+l.path);}
  assert.equal(H.sync.crossComputer,false);assert.match(H.sync.text,/沒有跨電腦自動同步/);assert.match(H.sync.text,/待覆核/);
});
