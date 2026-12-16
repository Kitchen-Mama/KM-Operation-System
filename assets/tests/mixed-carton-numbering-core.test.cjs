'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), path=require('node:path');
const pack=require(process.env.MIXED_CARTON_CORE ? path.resolve(process.env.MIXED_CARTON_CORE) : '../js/core/mixed-carton-packing.js');

const line=(id,quantity,series='SERIES')=>({id,sku:id,quantity,unitsPerCarton:40,itemKg:.25,series,
  note:`Factory note for ${id}\nKeep this line`,box:{length:50,width:40,height:30,unit:'cm',grossKg:12}});
const group=(a,b,id='MIXED-1')=>({id,representativeId:'A',members:[{lineId:'A',quantity:a},{lineId:'B',quantity:b}]});
const records=(a=40,b=40,groups=[group(a,b)])=>pack.annotate([line('A',a),line('B',b)],groups).map(l=>({
  id:'SHIP-'+l.id,sku:l.sku,quantity:l.quantity,cartons:l.ownedCartons,cbm:l.cbm,grossKg:l.grossKg,netKg:l.netKg,
  note:l.note,unitValue:l.id==='A'?2:3,currency:'USD',hsCode:'8509',origin:'CN',source:{factoryLine:l.id}
}));
const range=(blockId,start,end=start)=>({blockId,start,end});
const bounds=p=>p.blocks.map(b=>[b.id,b.start,b.end,b.cartons]);
function withMetadata(record, edit){
  const m=pack.metadata(record.note);
  edit(m);
  return {...record,note:pack.clean(record.note)+'\n[KMPACK1:'+encodeURIComponent(JSON.stringify(m))+']'};
}

test('a mixed physical box numbered 16 leaves legacy version, quantities, and physical totals intact',()=>{
  assert.equal(pack.VERSION,'MIXED_CARTONS_V1');
  assert.equal(pack.NUMBERING_VERSION,'MIXED_CARTON_NUMBERING_V1');
  const original=records(),before=JSON.stringify(original),numbers=[range('MIXED-1',16)];
  assert.deepEqual(bounds(pack.layout(original)),[['MIXED-1',1,1,1]]);
  assert.equal(Object.hasOwn(pack.metadata(original[0].note),'cartonNumbers'),false);
  const renamed=pack.renumber(original,numbers);
  assert.equal(JSON.stringify(original),before);
  renamed.forEach((record,i)=>{
    assert.notEqual(record,original[i]);
    assert.deepEqual({...record,note:original[i].note},original[i]);
    assert.equal(pack.clean(record.note),pack.clean(original[i].note));
    assert.deepEqual(pack.metadata(record.note),{...pack.metadata(original[i].note),cartonNumbers:numbers});
  });
  const p=pack.layout(JSON.parse(JSON.stringify(renamed)));
  assert.deepEqual(bounds(p),[['MIXED-1',16,16,1]]);
  assert.equal(p.physicalCartons,1);
  assert.deepEqual(p.totals,pack.layout(original).totals);
});

test('complete ranges cover mixed, metadata-owned ordinary, and nonmetadata ordinary blocks',()=>{
  const original=records(95,40,[group(15,40)]);
  const plain={id:'SHIP-C',sku:'C',quantity:30,cartons:3,cbm:.18,grossKg:36,netKg:7.5,note:'  Standalone note\r\n  unchanged ',unitValue:5};
  original.push(plain);
  const input=[range('ORDINARY:SHIP-C',30,32),range('ORDINARY:A',11,12),range('MIXED-1',16)];
  assert.deepEqual(bounds(pack.layout(original)),[['MIXED-1',1,1,1],['ORDINARY:A',2,3,2],['ORDINARY:SHIP-C',4,6,3]]);
  const canonical=[input[2],input[1],input[0]], renamed=pack.renumber(original,input);
  assert.deepEqual(pack.metadata(renamed[0].note).cartonNumbers,canonical);
  assert.deepEqual(pack.metadata(renamed[1].note).cartonNumbers,canonical);
  assert.deepEqual(renamed,pack.renumber(original,input.slice().reverse()));
  assert.deepEqual(renamed[2],plain);
  assert.notEqual(renamed[2],plain);
  assert.equal(pack.metadata(renamed[2].note),null);
  const p=pack.layout(renamed);
  assert.deepEqual(bounds(p),[['MIXED-1',16,16,1],['ORDINARY:A',11,12,2],['ORDINARY:SHIP-C',30,32,3]]);
  assert.equal(p.physicalCartons,6);
  assert.equal(p.blocks[1].rows[0].source,renamed[0]);
  assert.equal(p.blocks[2].rows[0].source,renamed[2]);
  assert.deepEqual(bounds(pack.layout(renamed.slice().reverse())),bounds(p));
  assert.deepEqual(pack.renumber(renamed,input),renamed);
});

test('document portions share a mixed number across SKU rows without counting a box twice',()=>{
  const original=records(95,40,[group(15,40)]);
  const numbered=pack.renumber(original,[range('MIXED-1',16),range('ORDINARY:A',17,18)]);
  for(const family of ['SHIPDETAIL','CI','PL','BOOKING']){
    const before=pack.portions(original,family),after=pack.portions(numbered,family);
    assert.deepEqual(after.map(row=>[row.start,row.end]),family==='SHIPDETAIL'?[[16,16],[16,16],[17,18]]:[[16,16],[17,18]]);
    assert.equal(after.reduce((sum,r)=>sum+r.cartons,0),3);
    const comparable=rows=>rows.map(({start,end,note,...r})=>r);
    assert.deepEqual(comparable(after),comparable(before),family);
  }
  const detail=pack.portions(numbered,'SHIPDETAIL');
  assert.deepEqual(detail.map(r=>[r.id,r.sku,r.quantity,r.cartons]),[['SHIP-A','A',15,1],['SHIP-B','B',40,0],['SHIP-A','A',80,2]]);
});

test('renumber replaces just the marker and preserves human text and foreign metadata fields exactly',()=>{
  const original=records(),raw=withMetadata(original[0],m=>{m.extra={source:'frozen'};}).note.split('\n').at(-1);
  original[0].note='  Prefix \r\n'+raw+'\r\n  Suffix  ';
  const renamed=pack.renumber(original,[range('MIXED-1',16)]);
  assert.equal(renamed[0].note.replace(/\[KMPACK1:[^\]]+\]/,raw),original[0].note);
  assert.deepEqual(pack.metadata(renamed[0].note).extra,{source:'frozen'});
  const edited=pack.renumber(renamed,[range('MIXED-1',64)]);
  assert.deepEqual(bounds(pack.layout(edited)),[['MIXED-1',64,64,1]]);
  assert.equal(edited[0].note.match(/\[KMPACK1:/g).length,1);
});

test('rejects incomplete, ambiguous, non-integer, invalid-span, and overlapping inputs',()=>{
  const fixture=records(95,40,[group(15,40)]), good=range('MIXED-1',16), ordinary=range('ORDINARY:A',17,18);
  for(const [name,input] of [
    ['not an array',{}],['partial',[good]],['extra',[good,ordinary,range('UNKNOWN',20)]],
    ['duplicate block',[good,range('MIXED-1',17)]],['unknown block',[good,range('UNKNOWN',17,18)]],
    ['sparse array',[good,,]],['missing end',[{blockId:'MIXED-1',start:16},ordinary]],
    ['short span',[good,range('ORDINARY:A',17)]],['long span',[good,range('ORDINARY:A',17,19)]],
    ['inverted span',[good,range('ORDINARY:A',18,17)]]
  ])assert.throws(()=>pack.renumber(fixture,input),{code:'MIXED_CARTON_NUMBERING_INVALID'},name);
  for(const n of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,Infinity,NaN,'16',true,null]){
    assert.throws(()=>pack.renumber(fixture,[range('MIXED-1',n),ordinary]),{code:'MIXED_CARTON_NUMBERING_INVALID'},String(n));
  }
  assert.throws(()=>pack.renumber(fixture,[good,range('ORDINARY:A',15,16)]),{code:'MIXED_CARTON_NUMBERING_OVERLAP'});
  const twoMixed=records(40,40,[group(20,20),group(20,20,'MIXED-2')]);
  assert.throws(()=>pack.renumber(twoMixed,[good,range('MIXED-2',16)]),{code:'MIXED_CARTON_NUMBERING_OVERLAP'});
  const max=Number.MAX_SAFE_INTEGER;
  assert.deepEqual(bounds(pack.layout(pack.renumber(records(),[range('MIXED-1',max)]))),[['MIXED-1',max,max,1]]);
});

test('stored ranges fail closed on missing, conflicting, or invalid metadata',()=>{
  const original=records(), numbered=pack.renumber(original,[range('MIXED-1',16)]);
  assert.throws(()=>pack.layout([numbered[0],original[1]]),{code:'MIXED_CARTON_NUMBERING_CONFLICT'});
  assert.throws(()=>pack.layout([numbered[0],withMetadata(numbered[1],m=>{m.cartonNumbers[0].start=17;m.cartonNumbers[0].end=17;})]),{code:'MIXED_CARTON_NUMBERING_CONFLICT'});
  for(const invalid of [null,[],[range('MIXED-1',0)],[range('UNKNOWN',16)],[{blockId:'MIXED-1',start:16}]]){
    const corrupt=original.map(r=>withMetadata(r,m=>{m.cartonNumbers=invalid;}));
    assert.throws(()=>pack.layout(corrupt),{code:'MIXED_CARTON_NUMBERING_INVALID'});
    assert.throws(()=>pack.portions(corrupt,'PL'),{code:'MIXED_CARTON_NUMBERING_INVALID'});
  }
  const ordinary=[{id:'A',sku:'A',quantity:40,cartons:1,note:'ordinary'}];
  assert.equal(pack.layout(ordinary),null);
  assert.throws(()=>pack.renumber(ordinary,[range('ORDINARY:A',16)]),{code:'MIXED_CARTON_NUMBERING_REQUIRES_METADATA'});
});
