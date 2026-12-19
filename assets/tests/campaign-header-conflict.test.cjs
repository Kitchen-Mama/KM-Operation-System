'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../js/core/campaign-builder');
const {world,body,fixture,scope,row}=require('./campaign-builder.test.cjs');
const existing={...scope,campaign_id:'EXISTING',campaign_name:'Existing campaign',status:'active'};

test('different labels resolve to the same window without mutating input or existing header',()=>{
 const data=fixture();data.campaigns=[existing];const requested={...scope,campaign_name:'New series label'};
 const before=JSON.stringify({data,requested}),target=C.resolveHeader(data,requested);
 assert.equal(target.scope.campaign_name,'Existing campaign');assert.equal(target.scope.append_campaign_id,'EXISTING');
 assert.equal(target.existing.id,'EXISTING');assert.equal(JSON.stringify({data,requested}),before);
});

test('new windows keep the requested name and do not gain an append target',()=>{
 const data=fixture();data.campaigns=[existing];const requested={...scope,start_date:'2026-12-11',end_date:'2026-12-12',campaign_name:'New'};
 const target=C.resolveHeader(data,requested);assert.deepEqual(target.scope,requested);assert.equal(target.existing,null);
});

for(const [field,value]of Object.entries({company:'Other',country:'CA',marketplace:'Walmart',promotion_type:'Best Deal',event_flag:'BFCM',start_date:'2026-11-30',end_date:'2026-12-11'})){
 test('identity never appends across '+field,()=>{
  const data=fixture();data.campaigns=[{...existing,[field]:value}];assert.equal(C.resolveHeader(data,scope).existing,null);
 });
}

test('identity normalization matches GS and supports normalized records',()=>{
 const h=world(),data=fixture(),header={...existing,company:'km',country:'us',marketplace:'amazon',promotion_type:'COUPON',event_flag:'NORMAL'};
 assert.equal(h.c.campaignKeyOf_(header),h.c.campaignKeyOf_(scope));data.campaigns=[header];assert.equal(C.resolveHeader(data,scope).existing.id,'EXISTING');
 data.campaigns=[{company:'KM',country:'US',marketplace:'Amazon',promotionType:'Coupon',eventFlag:'Normal',startDate:scope.start_date,endDate:scope.end_date,campaignId:'CAMEL',campaignName:'Label',marketplaceId:'SITE1',status:'active'}];
 assert.equal(C.resolveHeader(data,scope).existing.id,'CAMEL');
});

test('ambiguous, inactive, mismatched site and incomplete headers fail closed',()=>{
 const data=fixture();data.campaigns=[existing,{...existing,campaign_id:'OTHER'}];assert.throws(()=>C.resolveHeader(data,scope),/IDENTITY_AMBIGUOUS/);
 for(const status of ['draft','inactive','deleted','cancelled','canceled','rejected']){data.campaigns=[{...existing,status}];assert.throws(()=>C.resolveHeader(data,scope),/NOT_ACTIVE/);}
 for(const changes of [{marketplace_id:'OTHER'},{campaign_id:''},{campaign_name:''}]){data.campaigns=[{...existing,...changes}];assert.throws(()=>C.resolveHeader(data,scope),/HEADER_CONFLICT/);}
});

test('resolved UI scope appends through real GS journal, preserves original graph and replays once',()=>{
 const h=world(),first=body();first.scope.campaign_name='Existing series';first.lines=[row('A')];assert(h.call(first).success);
 const header=JSON.stringify(h.rows('campaigns')),oldFc=JSON.stringify(h.rows('fc_special_events'));
 const data=JSON.parse(h.c.handleCampaignBuilderGet_({scope}).getContent()).data;
 const request={...body(),request_id:'HEADER-RESOLVED-APPEND',scope:C.resolveHeader(data,{...scope,campaign_name:'New series'}).scope,lines:[row('B')]};
 const result=h.call(request);assert.equal(result.success,true,JSON.stringify(result));assert.equal(result.data.reused_campaign,true);
 assert.equal(JSON.stringify(h.rows('campaigns')),header);assert.equal(JSON.stringify([h.rows('fc_special_events')[0]]),oldFc);
 assert.equal(h.rows('campaign_sku_lines').length,2);assert.equal(h.rows('fc_special_events').length,2);
 const before=JSON.stringify(h.rows('fc_special_events'));assert.equal(h.call(request).replayed,true);assert.equal(JSON.stringify(h.rows('fc_special_events')),before);
 const duplicate=h.call({...request,request_id:'HEADER-DUPLICATE'});assert.equal(duplicate.success,false);assert.equal(JSON.stringify(h.rows('fc_special_events')),before);
});

test('stale target or renamed header cannot silently create or overwrite a campaign',()=>{
 for(const change of ['removed','renamed']){
  const h=world(),first=body();first.scope.campaign_name='Original';first.lines=[row('A')];assert(h.call(first).success);
  const data=JSON.parse(h.c.handleCampaignBuilderGet_({scope}).getContent()).data;
  const target=C.resolveHeader(data,{...scope,campaign_name:'New label'}).scope;
  if(change==='removed')h.tables.campaigns.deleteRow(2);else h.put('campaigns','campaign_id',target.append_campaign_id,'campaign_name','Renamed');
  const before=JSON.stringify(['campaigns','campaign_sku_lines','fc_special_events'].map(n=>h.rows(n)));
  assert.equal(h.call({...body(),request_id:'HEADER-STALE-'+change,scope:target,lines:[row('B')]}).success,false);
  assert.equal(JSON.stringify(['campaigns','campaign_sku_lines','fc_special_events'].map(n=>h.rows(n))),before);
 }
});
