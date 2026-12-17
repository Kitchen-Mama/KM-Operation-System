'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {read,parts}=require('./helpers/write-command-flight-world.cjs');
const source=read('assets/js/pages/request-order-draft.js').replace(/^    function /gm,'function ');
const code=parts(source,['_roMonthValue_','_roDateInputValue_']);
const month=new Function(code+'\nreturn _roMonthValue_;')();
for(const [input,expected] of [
 ['2027-01','2027-01'],[' 2027-01 ','2027-01'],['2026-12','2026-12'],
 ['2026-12-31','2026-12'],['2027-01-01','2027-01'],
 ['2026-12-31T16:00:00.000Z','2027-01'],
 ['2026-11-30T16:00:00.000Z','2026-12'],
 ['2027-01-31T16:00:00.000Z','2027-02'],
 ['2027-02-28T16:00:00.000Z','2027-03'],
 ['2027-03-31T16:00:00.000Z','2027-04'],
 ['2026-12-31T15:59:59.999Z','2026-12'],
 ['2027-01-01T00:00:00+08:00','2027-01'],
 ['2026-12-31T23:00:00-08:00','2027-01'],
 ['2028-02-29T16:00:00Z','2028-03']
])test('month read normalizes '+input+' to '+expected,()=>assert.equal(month(input),expected));
for(const input of [null,undefined,'','2027-00','2027-13','2027-1','2027-02-30','2027-02-30T16:00:00Z','2027-01-01T00:00:00','2027-01-01T00:00:00+99:00','invalid',true,123])
 test('invalid or unqualified month remains unconfirmed: '+String(input),()=>assert.equal(month(input),''));
test('the same timestamp decodes identically in different operator timezones',()=>{
 const old=process.env.TZ;
 try{for(const zone of ['UTC','America/Los_Angeles','Asia/Taipei']){process.env.TZ=zone;assert.equal(month('2026-12-31T16:00:00.000Z'),'2027-01');}}
 finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}
});
