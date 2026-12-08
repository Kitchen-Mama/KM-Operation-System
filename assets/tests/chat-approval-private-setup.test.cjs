'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../specs/active/apps-script/92_chat_live_setup.gs'),'utf8');
const expected=['KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL','KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','KM_CHAT_APPROVAL_SITE_URL'];
function world(opts={}){
  const props=new Map(Array.from({length:54},(_,i)=>['SYNTHETIC_EXISTING_'+i,'SYNTHETIC-SECRET-'+i]));
  let held=false;const writes=[],logs=[];
  const store={getProperty:k=>props.get(k)??null,getKeys:()=>Array.from(props.keys()),deleteProperty:k=>{writes.push(k);props.delete(k);},setProperties:(data,remove)=>{
    assert.equal(remove,false);for(const [k,v] of Object.entries(data)){writes.push(k);props.set(k,v);if(opts.partialFailure)throw Error('PRIVATE-EXCEPTION');}
  }};
  const ctx=vm.createContext({console:{log:x=>logs.push(x)},kmChatLiveScheduleGuard_:()=>{if(opts.wrongEnvironment)throw Error('PRODUCTION_REQUIRED');},
    Session:{getActiveUser:()=>({getEmail:()=>opts.active===undefined?'editor@example.invalid':opts.active}),getEffectiveUser:()=>({getEmail:()=> 'editor@example.invalid'})},
    PropertiesService:{getScriptProperties:()=>store},LockService:{getScriptLock:()=>({tryLock:()=>{held=!opts.busy;return held;},releaseLock:()=>{held=false;}})}});
  vm.runInContext(src,ctx);return {props,writes,logs,held:()=>held,run:()=>ctx.kmChatLivePreparePrivateSettings()};
}
test('provision exactly three fixed properties beyond 50 without deleting any existing value',()=>{
  const w=world(),before=Array.from(w.props.entries()),r=w.run();assert.equal(r.prepared,true);assert.equal(r.created_count,3);assert.equal(r.total_properties,57);
  assert.deepEqual(w.writes.slice().sort(),expected.slice().sort());for(const [k,v] of before)assert.equal(w.props.get(k),v);
  assert.equal(w.props.get(expected[0]),'');assert.equal(w.props.get(expected[1]),'');assert.equal(w.props.has('KM_CHAT_APPROVAL_ENABLED'),false);assert.equal(w.held(),false);
  assert.equal(w.logs.join('').includes('SYNTHETIC-SECRET'),false);assert.equal(w.logs.join('').includes('editor@example.invalid'),false);
});
test('idempotent rerun and existing webhook, mention and URL are never overwritten',()=>{
  const w=world();for(const k of expected)w.props.set(k,'PRIVATE-EXISTING');const before=Array.from(w.props.entries());
  for(let i=0;i<2;i++){const r=w.run();assert.equal(r.created_count,0);assert.equal(r.already_present_count,3);}
  assert.equal(w.writes.length,0);assert.deepEqual(Array.from(w.props.entries()),before);assert.equal(w.logs.join('').includes('PRIVATE-EXISTING'),false);
});
test('anonymous, delegated, wrong-environment and busy execution make zero writes',()=>{
  for(const opts of [{active:''},{active:'other@example.invalid'},{wrongEnvironment:true},{busy:true}]){const w=world(opts);assert.throws(w.run);assert.equal(w.writes.length,0);}
});
test('an enabled notifier refuses provisioning and remains enabled',()=>{
  const w=world();w.props.set('KM_CHAT_APPROVAL_ENABLED','ENABLED');assert.throws(w.run,/DISABLE_NOTIFICATIONS/);assert.equal(w.writes.length,0);assert.equal(w.props.get('KM_CHAT_APPROVAL_ENABLED'),'ENABLED');assert.equal(w.held(),false);
});
test('partial default write is rolled back without touching unrelated secrets or exposing exception',()=>{
  const w=world({partialFailure:true}),before=Array.from(w.props.entries());assert.throws(w.run,/PREPARE_FAILED_RUN_READ_ONLY_CHECK/);
  assert.deepEqual(Array.from(w.props.entries()),before);assert.equal(w.held(),false);
});
