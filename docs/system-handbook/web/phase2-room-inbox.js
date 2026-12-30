(function(r){
  'use strict';
  var c=r.KMTaskCatalog,rooms=r.KMPhase2Rooms||{};
  if(!c||!c.hierarchy||!c.roadmap||!Array.isArray(c.tasks))return;
  var defs={
    a:[['P2A-CARRIER-FINAL','Carrier five-table candidate']],
    b:[['P2B-ROUTES','Routes / events / locations candidate'],['P2B-JOBS-DOCS','Jobs and generated documents candidate'],['P2B-PROCUREMENT','Request / purchase order candidate'],['P2B-PACKING','Packing workflow candidate'],['P2B-REGIONAL-TAX','Regional and tax contract candidate']],
    c:[['P2C-EVENTS-SIX-COLUMNS','Kitchen Mama event / six-column review']]
  },prefix={a:'carrier',b:'consolidation',c:'events'},all=[],revisions=[],errors=[];
  Object.keys(defs).forEach(function(room){
    var pack=rooms[room],expected=defs[room].map(function(d){return d[0];});
    var valid=pack&&typeof pack.revision==='string'&&/^[a-z0-9-]{1,12}$/.test(pack.revision)&&Array.isArray(pack.tasks)&&pack.tasks.length===expected.length;
    if(valid)valid=pack.tasks.every(function(x,i){return x&&x.id===expected[i]&&['ready','doing','review','blocked'].indexOf(x.status)>=0&&typeof x.workComplete==='boolean'&&(x.status!=='review'||x.workComplete)&&typeof x.summary==='string'&&x.summary.length<=1000&&typeof x.evidence==='string'&&x.evidence.indexOf('docs/phase2/prep-r1/'+prefix[room]+'/')===0&&!x.evidence.includes('..')&&!/^[a-z]+:/i.test(x.evidence)&&x.ownerAccepted!==true&&x.codexAccepted!==true&&!Object.prototype.hasOwnProperty.call(x,'technicalReview');});
    if(!valid){errors.push({room:room,code:'INVALID_ROOM_UPDATE'});return;}
    revisions.push(pack.revision);
    var item='I-P2-ROOM-'+room.toUpperCase();
    if(c.hierarchy.items.some(function(x){return x.id===item;})){errors.push({room:room,code:'DUPLICATE_ROOM'});return;}
    c.hierarchy.items.push({id:item,title:'Phase2 prep / room '+room.toUpperCase(),owner:'role.claude',goal:'One isolated preparation goal at a time; no production changes.',doneWhen:'Owner and Codex accept the exact delivered candidate.',queue:false,acceptance:[]});
    pack.tasks.forEach(function(x,i){
      var id=x.id;
      if(c.tasks.some(function(t){return t.id===id;})){errors.push({room:room,code:'DUPLICATE_TASK'});return;}
      var t={id:id,owner:'claude',participants:'joint',phase:'contract',title:defs[room][i][1],status:x.status,priority:'P1',description:x.summary,blocker:x.status==='blocked'?x.summary:'',dependsOn:[],source:'Owner decisions / isolated Claude room '+room.toUpperCase(),steps:[{id:'work',text:'Deliver the scoped candidate, evidence and complete report',done:x.workComplete},{id:'owner-review',text:'Owner and Codex final acceptance',done:false}]};
      if(x.status==='review')t.handoff={from:'claude',to:'owner',acknowledged:false,at:'pending-review',summary:x.summary,evidence:x.evidence,reviewStepId:'owner-review'};
      c.tasks.push(t);all.push(id);
      c.hierarchy.subitems[id]={item:item,executor:'role.claude',type:'\u5de5\u7a0b\u5be6\u4f5c',ownerAction:false,goal:defs[room][i][1],action:'Prepare one candidate and stop; do not apply it.',scope:'Only the assigned isolated branch and output directory.',doneWhen:'Candidate complete; Owner and Codex acceptance remains unchecked.',blocker:'',base:'Owner-approved phase2 preparation starter',report:x.evidence,reviewers:['role.codex','role.owner'],nextHandler:'role.codex',businessChecker:'role.owner',related:[],links:[{label:'Candidate report',path:x.evidence}]};
    });
  });
  if(all.length)c.roadmap.stages.push({id:'P2-PREP',title:'Phase2 isolated preparation',kind:'current',owner:'role.claude',goal:'Carrier, DB consolidation and employee-perspective event review in three isolated branches.',gate:'Review-only candidates. No SQL, Live, GS, schedule, deployment or main push.',tasks:all});
  c.version=String(c.version).slice(0,65)+'-p2d1-'+revisions.join('-');
  c.publishedMain='ebbc230cbc470ba94c28665c617c99a59d03271a';
  c.delegatedPreparation={version:1,roomCount:3,errors:errors,acceptance:'Owner and Codex only'};
})(typeof globalThis!=='undefined'?globalThis:this);
