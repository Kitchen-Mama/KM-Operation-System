'use strict';
// Release gate for the task catalog (round n). Without --release it only reports; with --release it exits 1 while the
// integrator constant INTEGRATOR_FILL_REVIEW_PACK in web/data/tasks.js still holds the placeholder digest, or while a
// link marked pending has not been produced. The Owner workbook (*.xlsx) is never opened or stat-ed here.
const fs=require('node:fs'),path=require('node:path');
const M=require('../web/task-model.js'),C=require('../web/data/tasks.js');
function check(catalog,root,references={}){
  const problems=[],pack=catalog.reviewPack;
  if(!M.packFrozen(pack))problems.push('REVIEW_PACK_DIGEST_PLACEHOLDER: '+String(pack&&pack.digest));
  if(pack&&pack.pending)problems.push('REVIEW_PACK_PENDING: set pending:false after the r3 pack and Owner four tables exist');
  for(const[id,s]of Object.entries(catalog.hierarchy.subitems))for(const l of s.links){
    if(l.noStat)continue;
    const target=String(references[l.path]||l.path).split('#')[0];
    if(l.pending){if(!fs.existsSync(path.join(root,target)))problems.push('PENDING_LINK_MISSING '+id+' '+l.path);continue;}
    if(!fs.existsSync(path.join(root,target)))problems.push('LINK_MISSING '+id+' '+l.path);
  }
  return problems;
}
module.exports={check};
if(require.main===module){
  const release=process.argv.includes('--release'),delivery=require('../web/data/delivery-config.js');
  const root=path.resolve(__dirname,delivery.mode==='portable'?'..':'../../..');
  const problems=check(C,root,delivery.mode==='portable'?delivery.references:{});
  for(const p of problems)console.log((release?'FAIL ':'WARN ')+p);
  console.log((problems.length?(release?'RELEASE GATE FAIL':'NOT RELEASABLE (report only)'):'RELEASE GATE PASS')+' problems='+problems.length+' catalog='+C.version);
  process.exitCode=release&&problems.length?1:0;
}
