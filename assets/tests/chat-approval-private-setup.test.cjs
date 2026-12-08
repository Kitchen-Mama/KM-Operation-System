'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const core=require('../specs/candidates/chat-approval/chat-approval-cooldown-core.js');
const wrapper=require('../specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js');
const source=fs.readFileSync(path.join(__dirname,'../specs/active/apps-script/92_chat_live_setup.gs'),'utf8');
const configSource=fs.readFileSync(path.join(__dirname,'../specs/active/apps-script/91_chat_live_schedule.gs'),'utf8');
const token='a'.repeat(32),email='editor@example.invalid';
const input={webhook:'https://chat.googleapis.com/v1/spaces/SYNTHETIC/messages?key=synthetic&token=synthetic',mention:'100000000001',siteUrl:'https://example.invalid/'};
function world(opts={}) {
  const properties=new Map(Array.from({length:54},(_,i)=>['SYNTHETIC_EXISTING_'+i,'value-'+i]));
  const cache=new Map(),writes=[];let html='',held=false,writeFailed=false;
  const store={getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>{writes.push(k);properties.set(k,v);},deleteProperty:k=>{writes.push(k);properties.delete(k);},setProperties:(obj,remove)=>{
    assert.equal(remove,false);
    for(const [k,v] of Object.entries(obj)){writes.push(k);properties.set(k,v);if(opts.partialFailure&&!writeFailed){writeFailed=true;throw Error('SYNTHETIC-PRIVATE-ERROR');}}
  }};
  const context=vm.createContext({Date,console,KMChatApprovalCooldown:core,KMChatApprovalWrapper:wrapper,
    Session:{getActiveUser:()=>({getEmail:()=>opts.active===undefined?email:opts.active}),getEffectiveUser:()=>({getEmail:()=>email})},
    PropertiesService:{getScriptProperties:()=>store},Utilities:{getUuid:()=>token},
    CacheService:{getUserCache:()=>({get:k=>cache.get(k)??null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
    LockService:{getScriptLock:()=>({tryLock:()=>{held=!opts.busy;return held;},releaseLock:()=>{held=false;}})},
    HtmlService:{createHtmlOutput:s=>{html=s;const out={setWidth:()=>out,setHeight:()=>out};return out;}},
    SpreadsheetApp:{getUi:()=>({showModalDialog:()=>{}})}
  });
  vm.runInContext(configSource,context);context.kmChatLiveScheduleGuard_=()=>{if(opts.wrongEnvironment)throw Error('PRODUCTION_REQUIRED');};
  vm.runInContext(source,context);
  return {context,properties,cache,writes,html:()=>html,held:()=>held,open:()=>context.kmChatLiveOpenPrivateSetup(),save:(data=input,t=token)=>context.kmChatLiveSavePrivateSetup(t,data)};
}
test('private modal does not prefill secrets or write Script Properties',()=>{
  const w=world();w.open();assert.equal(w.writes.length,0);assert.match(w.html(),/type="password"/);assert.ok(!w.html().includes(input.webhook));
  assert.match(w.html(),/kmChatLiveSavePrivateSetup/);assert.equal(w.cache.size,1);
  assert.ok(!/[;,]status=/.test(w.html()), 'do not shadow the browser window.status string property');
});
test('save adds exactly three keys beyond 50, retains all existing properties and stays disabled',()=>{
  const w=world(),before=Array.from(w.properties.entries());w.open();const r=w.save();
  assert.equal(r.saved,true);assert.equal(r.notifications_enabled,false);assert.equal(w.properties.size,57);
  for(const [k,v] of before)assert.equal(w.properties.get(k),v);
  assert.deepEqual(Array.from(new Set(w.writes)).sort(),['KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL','KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','KM_CHAT_APPROVAL_SITE_URL'].sort());
  assert.equal(w.properties.has('KM_CHAT_APPROVAL_ENABLED'),false);assert.equal(w.held(),false);
  assert.equal(JSON.stringify(r).includes('synthetic'),false);assert.equal(w.save().saved,false);
});
test('anonymous, delegated or wrong-environment execution cannot open or save',()=>{
  for(const opts of [{active:''},{active:'other@example.invalid'},{wrongEnvironment:true}]){
    const w=world(opts);assert.throws(()=>w.open());assert.throws(()=>w.save());assert.equal(w.writes.length,0);
  }
});
test('missing, expired, mismatched and malformed tickets refuse without configuration writes',()=>{
  for(const kind of ['missing','expired','user','badToken']) {
    const w=world();if(kind!=='missing')w.open();
    if(kind==='expired')w.cache.set('CHAT_LIVE_SETUP_'+token,JSON.stringify({user:email,expires:1}));
    if(kind==='user')w.cache.set('CHAT_LIVE_SETUP_'+token,JSON.stringify({user:'other@example.invalid',expires:Date.now()+60000}));
    assert.equal(w.save(input,kind==='badToken'?'invalid':token).saved,false);assert.equal(w.writes.length,0);
  }
});
test('enabled notifications and busy lock prevent setup writes',()=>{
  const enabled=world();enabled.properties.set('KM_CHAT_APPROVAL_ENABLED','ENABLED');assert.throws(()=>enabled.open());
  const changed=world();changed.open();changed.properties.set('KM_CHAT_APPROVAL_ENABLED','ENABLED');assert.equal(changed.save().saved,false);
  const busy=world({busy:true});busy.open();assert.equal(busy.save().saved,false);
  for(const w of [enabled,changed,busy])assert.equal(w.writes.length,0);
});
test('malformed values, shared TEST space and corrupt state fail the real configuration guard',()=>{
  const variants=[{webhook:'https://example.invalid/'},{mention:'not-a-number'},{siteUrl:'http://example.invalid/'},{webhook:null}];
  for(const v of variants){const w=world();w.open();assert.equal(w.save(Object.assign({},input,v)).saved,false);assert.equal(w.writes.length,0);}
  for(const [k,v] of [['KM_CHAT_APPROVAL_TEST_WEBHOOK_URL',input.webhook],['KM_CHATN_LIVE_STATE','corrupt']]){
    const w=world();w.properties.set(k,v);w.open();assert.equal(w.save().saved,false);assert.equal(w.writes.length,0);assert.equal(w.properties.get(k),v);
  }
});
test('partial write failure restores only the three keys, without returning private exception text',()=>{
  const w=world({partialFailure:true});w.properties.set('KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','100000000009');const before=Array.from(w.properties.entries());
  w.open();const r=w.save();assert.equal(r.saved,false);assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
  assert.deepEqual(Array.from(w.properties.entries()).sort(),before.sort());assert.equal(w.held(),false);
});
