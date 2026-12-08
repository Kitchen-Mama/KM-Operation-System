'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..', '..');
const core = require('../specs/candidates/chat-approval/chat-approval-cooldown-core.js');
const wrapper = require('../specs/candidates/chat-approval-wrapper/chat-approval-wrapper-candidate.js');
const T = (day, hour, minute = 0) => Date.UTC(2026, 11, 8 + day, hour - 8, minute);
const config = { mode: 'LIVE', webhookPresent: true, mentionUserId: '100000000001', dailySchedule: 'DAILY_10_15' };
const rows = [{ shipping_plan_id: 'SYNTHETIC-P1', plan_version: 1, shipping_plan_no: 'SYNTHETIC-1', submitted_at: '2026-12-08 08:00:00' }];
function decide(now, raw, input = rows, cfg = config) {
  return core.decide(now, cfg, { takenAt: now, stateRev: raw ? JSON.parse(raw).sr : 0, rows: input }, raw, 'worker');
}
function settled(d, outcome = { type: 'HTTP', status: 200 }) {
  assert.equal(d.send, true);
  return core.applyOutcome(d.stateRaw, d.reservation, outcome).stateRaw;
}
test('LIVE sends the same pending round once at 10 and once at 15, then next day', () => {
  const am = decide(T(0, 10), null); assert.equal(am.action, 'SEND_DAILY');
  const a = settled(am);
  assert.equal(decide(T(0, 10, 59), a).action, 'SKIP_DAILY_ALREADY_DONE');
  const pm = decide(T(0, 15), a); assert.equal(pm.action, 'SEND_DAILY');
  const p = settled(pm);
  assert.equal(decide(T(0, 15, 59), p).action, 'SKIP_DAILY_ALREADY_DONE');
  assert.equal(decide(T(1, 10), p).action, 'SEND_DAILY');
});
test('LIVE never sends new or catch-up notices outside either window, including boundaries', () => {
  for (const [h, m] of [[0,0], [9,59], [11,0], [12,0], [14,59], [16,0], [23,59]])
    assert.equal(decide(T(0,h,m), null).action, 'SKIP_OUTSIDE_SCHEDULE');
  assert.equal(decide(T(0,15), null).send, true);
});
test('empty pending and unreadable state do not send or reset the ledger', () => {
  assert.equal(decide(T(0,10), null, []).action, 'SKIP_NOTHING_PENDING');
  const d = core.decide(T(0,15), config, { takenAt:T(0,15), stateRev:0, rows }, 'bad', 'worker');
  assert.equal(d.action, 'STATE_UNREADABLE'); assert.equal(d.store, false);
});
test('failed or unknown AM delivery is not retried in AM; PM is an independent scheduled reminder', () => {
  for (const o of [{ type:'HTTP', status:429 }, { type:'TIMEOUT' }, { type:'EXCEPTION' }]) {
    const raw = settled(decide(T(0,10), null), o);
    assert.equal(decide(T(0,10,30), raw).send, false);
    assert.equal(decide(T(0,15), raw).send, true);
  }
});
test('legacy LIVE state is kept and shared three-hour cooldown is obeyed at slot start', () => {
  const legacy = Object.assign({}, config); delete legacy.dailySchedule;
  const raw = settled(decide(T(0,13), null, rows, legacy));
  assert.equal(decide(T(0,15), raw).action, 'SKIP_DAILY_IN_COOLDOWN');
  assert.equal(decide(T(0,15,59), raw).send, false);
  assert.equal(decide(T(1,10), raw).send, true);
});
test('TEST retains its original policy even if a LIVE schedule field is passed', () => {
  assert.equal(decide(T(0,13), null, rows, Object.assign({}, config, {mode:'TEST'})).action, 'SEND_NEW');
});
test('real wrapper passes the LIVE schedule and suppresses outside-window HTTP', () => {
  const props = new Map([
    ['KM_CHAT_APPROVAL_MODE','LIVE'], ['KM_CHAT_APPROVAL_LIVE_SCHEDULE','DAILY_10_15'],
    ['KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL','https://chat.googleapis.com/v1/spaces/SYNTHETIC/messages?key=synthetic&token=synthetic'],
    ['KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','100000000001']
  ]);
  let now=T(0,13), held=false, http=0;
  const ad = {props:{getProperty:k=>props.get(k) ?? null,setProperty:(k,v)=>props.set(k,v)},
    lock:{tryLock:()=>{held=true;return true;},hasLock:()=>held,releaseLock:()=>{held=false;}},
    clock:{now:()=>now},newWorkerId:()=> 'worker',
    sheet:{readShippingPlans:()=>[
      ['shipping_plan_id','parent_shipping_plan_id','shipping_plan_no','status','plan_version','submitted_at','completed_at'],
      ['P','P','SYNTHETIC-1','pending_approval',1,'2026-12-08 08:00:00','']]},
    http:{post:()=>{http++;return {status:200,body:'{"name":"spaces/SYNTHETIC/messages/1"}'};}}};
  const first=wrapper.runScan(core,ad); assert.equal(first.decision,'SKIP_OUTSIDE_SCHEDULE'); assert.equal(http,0);
  now=T(0,15); wrapper.runScan(core,ad); assert.equal(http,1);
  wrapper.runScan(core,ad); assert.equal(http,1);
});
function helperWorld(options = {}) {
  const props=new Map([
    ['KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL','https://chat.googleapis.com/v1/spaces/SYNTHETIC/messages?key=synthetic&token=synthetic'],
    ['KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','100000000001'], ['KM_CHAT_APPROVAL_SITE_URL','https://example.invalid/'],
    ['KM_CHATN_LIVE_STATE',settled(decide(T(0,10),null))]
  ]);
  let next=0, held=false;
  const trigger=h=>({h,getHandlerFunction(){return this.h;}});
  const timers=[trigger('runDailyShipmentConfirmScan'),trigger('unrelated'),trigger('kmChatApprovalReminderRun')];
  const made=[];
  const context=vm.createContext({console:{log(){}},Date,
    RTR_PRODUCTION_PROFILE_:{db_fp:'8fa2c42600619bf8'},
    KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_:'CHAT-APPROVAL-NOTIFIER-20261208-RO6',
    KMChatApprovalCooldown:core,KMChatApprovalWrapper:wrapper,kmChatApprovalReminderRun:()=>{context.sent++;},sent:0,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    SpreadsheetApp:{getActiveSpreadsheet:()=>({getId:()=> 'SYNTHETIC-PRODUCTION'})},
    Utilities:{DigestAlgorithm:{SHA_256:'SHA'},Charset:{UTF_8:'UTF8'},
      computeDigest:()=>Array.from(Buffer.from((options.sandbox?'0000000000000000':'8fa2c42600619bf8')+'0'.repeat(48),'hex')),
      formatDate:()=>String(options.hour??15)},
    LockService:{getScriptLock:()=>({tryLock:()=>{if(options.busy)return false;held=true;return true;},releaseLock:()=>{held=false;}})},
    ScriptApp:{getProjectTriggers:()=>timers.slice(),deleteTrigger:t=>timers.splice(timers.indexOf(t),1),
      newTrigger:h=>{const spec={h}; const b={timeBased:()=>b,inTimezone:x=>{spec.zone=x;return b;},atHour:x=>{spec.hour=x;return b;},nearMinute:x=>{spec.minute=x;return b;},everyDays:x=>{spec.days=x;return b;},create:()=>{
        if(options.failSecond&&++next===2)throw Error('synthetic failure'); const t=trigger(h);timers.push(t);made.push(spec);return t;}};return b;}}
  });
  vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/91_chat_live_schedule.gs'),'utf8'),context);
  return {context,props,timers,made,held:()=>held};
}
test('installer creates only 10/15 Taipei timers, can rerun, preserves ledger and Confirm', () => {
  const w=helperWorld(), state=w.props.get('KM_CHATN_LIVE_STATE');
  for(let i=0;i<2;i++){
    const r=w.context.kmChatLiveInstallTwiceDaily();assert.equal(r.own_timers,2);assert.equal(r.legacy_timers,0);
    assert.equal(w.timers.length,4); assert.equal(w.props.get('KM_CHATN_LIVE_STATE'),state);assert.equal(w.held(),false);
  }
  assert.deepEqual(w.made.map(x=>[x.zone,x.hour,x.minute,x.days]),[['Asia/Taipei',10,15,1],['Asia/Taipei',15,15,1],['Asia/Taipei',10,15,1],['Asia/Taipei',15,15,1]]);
});
test('wrong environment, missing credentials, bad ledger and busy lock make zero configuration changes', () => {
  for(const opts of [{sandbox:true},{busy:true},{missing:true},{badLedger:true}]){
    const w=helperWorld(opts);
    if(opts.missing)w.props.delete('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL');
    if(opts.badLedger)w.props.set('KM_CHATN_LIVE_STATE','corrupt');
    const before=Array.from(w.props.entries());assert.throws(()=>w.context.kmChatLiveInstallTwiceDaily());
    assert.deepEqual(Array.from(w.props.entries()),before);assert.equal(w.made.length,0);assert.equal(w.timers.length,3);
  }
});
test('partial trigger creation failure rolls back new timers without deleting old ones or resetting state', () => {
  const w=helperWorld({failSecond:true}),before=Array.from(w.props.entries());
  assert.throws(()=>w.context.kmChatLiveInstallTwiceDaily());assert.deepEqual(Array.from(w.props.entries()),before);
  assert.equal(w.timers.length,3);assert.equal(w.held(),false);
});
test('scheduled entry requires enabled LIVE twice-daily configuration and current time window', () => {
  const w=helperWorld();w.context.kmChatLiveScheduledReminder();assert.equal(w.context.sent,0);
  w.context.kmChatLiveInstallTwiceDaily();w.context.kmChatLiveScheduledReminder();assert.equal(w.context.sent,1);
  const outside=helperWorld({hour:13});outside.context.kmChatLiveInstallTwiceDaily();outside.context.kmChatLiveScheduledReminder();assert.equal(outside.context.sent,0);
});

test('read-only diagnostics distinguish missing, malformed and shared destinations without exposing values', () => {
  const cases = [
    ['LIVE_WEBHOOK_MISSING',w=>w.props.delete('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL')],
    ['LIVE_WEBHOOK_MALFORMED',w=>w.props.set('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL','https://chat.google.com/room/SYNTHETIC')],
    ['LIVE_WEBHOOK_MALFORMED',w=>w.props.set('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL',' '+w.props.get('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL'))],
    ['TEST_WEBHOOK_MALFORMED',w=>w.props.set('KM_CHAT_APPROVAL_TEST_WEBHOOK_URL','SYNTHETIC-BAD-SECRET')],
    ['LIVE_TEST_SPACE_SHARED',w=>w.props.set('KM_CHAT_APPROVAL_TEST_WEBHOOK_URL',w.props.get('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL').replace('SYNTHETIC/messages','synthetic/messages'))],
    ['LIVE_MENTION_REQUIRED',w=>w.props.set('KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID','SYNTHETIC-NOT-A-NUMBER')],
    ['LIVE_SITE_URL_REQUIRED',w=>w.props.delete('KM_CHAT_APPROVAL_SITE_URL')],
    ['STATE_UNREADABLE_DO_NOT_RESET',w=>w.props.set('KM_CHATN_LIVE_STATE','SYNTHETIC-BAD-STATE')]
  ];
  for(const [issue,change] of cases) {
    const w=helperWorld();change(w);const before=Array.from(w.props.entries());
    const r=w.context.kmChatLiveScheduleReadOnly();assert.equal(r.config_ready,false);assert.ok(r.issues.includes(issue));
    const shown=JSON.stringify(r);
    for(const secret of ['SYNTHETIC','synthetic','100000000001','https://','key=','token=','example.invalid']) assert.equal(shown.includes(secret),false);
    if(issue==='LIVE_WEBHOOK_MALFORMED'&&w.props.get('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL').startsWith(' ')) assert.equal(r.checks.live_webhook_outer_whitespace,true);
    assert.throws(()=>w.context.kmChatLiveInstallTwiceDaily(),new RegExp(issue));
    assert.deepEqual(Array.from(w.props.entries()),before);assert.equal(w.made.length,0);assert.equal(w.context.sent,0);
  }
});

test('absent TEST webhook is allowed; a valid separate TEST space passes without rewriting credentials', () => {
  const w=helperWorld();assert.equal(w.context.kmChatLiveScheduleReadOnly().config_ready,true);
  w.props.set('KM_CHAT_APPROVAL_TEST_WEBHOOK_URL',w.props.get('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL').replace('/SYNTHETIC/','/SYNTHETIC-TEST/'));
  const before=Array.from(w.props.entries()),r=w.context.kmChatLiveScheduleReadOnly();
  assert.equal(r.config_ready,true);assert.equal(r.checks.distinct_spaces,true);assert.equal(r.issues.length,0);
  assert.deepEqual(Array.from(w.props.entries()),before);
});
