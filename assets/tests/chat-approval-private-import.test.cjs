'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.join(__dirname,'../specs/active/apps-script'),core=require('../specs/candidates/chat-approval/chat-approval-cooldown-core.js'),wrapper=require('../specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js');
const user='owner@example.invalid',input={KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL:'https://chat.googleapis.com/v1/spaces/SYNTHETIC/messages?key=synthetic&token=synthetic',KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID:'100000000001',KM_CHAT_APPROVAL_SITE_URL:'https://example.invalid/'};
function world(opts={}){
  const props=new Map([['UNRELATED','SECRET-OTHER']]),logs=[];let writes=0,reads=0,held=false,index=0;
  const store={getProperty:k=>props.get(k)??null,deleteProperty:k=>props.delete(k),setProperty:(k,v)=>props.set(k,v),setProperties:(v,remove)=>{assert.equal(remove,false);writes++;Object.entries(v).forEach(([k,x])=>props.set(k,x));}};
  const file={isTrashed:()=>false,getOwner:()=>({getEmail:()=>opts.wrongOwner?'other@example.invalid':user}),getSize:()=>300,getId:()=> 'SYNTHETIC-FILE',getBlob:()=>{reads++;return {getDataAsString:()=>opts.badJson?'SECRET-BAD-JSON':JSON.stringify(opts.input||input)};}};
  const ctx=vm.createContext({console:{log:x=>logs.push(x)},Session:{getActiveUser:()=>({getEmail:()=>user})},PropertiesService:{getScriptProperties:()=>store},KMChatApprovalCooldown:core,KMChatApprovalWrapper:wrapper,
    DriveApp:{getFilesByName:name=>{assert.equal(name,'KM_LIVE_CHAT_SETTINGS.private.json');return {hasNext:()=>index<(opts.missing?0:opts.duplicate?2:1),next:()=>{index++;return file;}};}},
    Drive:{Permissions:{list:()=>({permissions:opts.shared?[{type:'anyone',role:'reader'}]:[{type:'user',role:'owner',emailAddress:user}]})}},
    LockService:{getScriptLock:()=>({tryLock:()=>{held=true;return true;},releaseLock:()=>{held=false;}})}});
  vm.runInContext(fs.readFileSync(path.join(dir,'91_chat_live_schedule.gs'),'utf8'),ctx);ctx.kmChatLiveSetupUser_=()=>{};
  vm.runInContext(fs.readFileSync(path.join(dir,'93_chat_live_private_import.gs'),'utf8'),ctx);
  return {props,logs,run:()=>ctx.kmChatLiveImportPrivateSettings(),writes:()=>writes,reads:()=>reads,held:()=>held};
}
test('owner-only file imports exactly three keys without enabling, file edits or secret logs',()=>{
  const w=world(),r=w.run();assert.equal(r.saved,true);assert.equal(w.writes(),1);assert.equal(w.props.size,4);assert.equal(w.props.get('UNRELATED'),'SECRET-OTHER');assert.equal(w.props.has('KM_CHAT_APPROVAL_ENABLED'),false);assert.equal(w.held(),false);
  for(const s of ['synthetic','100000000001','owner@example.invalid','SECRET-OTHER'])assert.equal(w.logs.join('').includes(s),false);
});
test('shared or wrong-owner file is refused before its secret content is read',()=>{
  for(const opts of [{shared:true},{wrongOwner:true}]){const w=world(opts);assert.throws(w.run);assert.equal(w.reads(),0);assert.equal(w.writes(),0);}
});
test('missing, duplicate or malformed file is refused without configuration changes',()=>{
  for(const opts of [{missing:true},{duplicate:true},{badJson:true}]){const w=world(opts);assert.throws(w.run);assert.equal(w.writes(),0);assert.equal(w.props.size,1);}
});
test('unexpected fields or invalid values fail the canonical configuration guard',()=>{
  for(const values of [Object.assign({},input,{extra:'SECRET'}),Object.assign({},input,{KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL:''}),Object.assign({},input,{KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID:'not-numeric'})]){const w=world({input:values});assert.throws(w.run);assert.equal(w.writes(),0);assert.equal(w.held(),false);}
});
