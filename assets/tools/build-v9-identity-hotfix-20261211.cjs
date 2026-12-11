'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),base='24d144dac2ffae324a394244be76e7e3a7dfcd8c';
const v9='e981ba275eb714616423d8648e03208f63c33039c9eee5642ff7b48962087a1f';
function build(guard,index){
 assert(!guard.includes('preV9IdentityPolicy'),'Hotfix already applied');
 const anchor='    var preRefurbPolicy =';assert(guard.includes(anchor));
 guard=guard.replace(anchor,"    var preV9IdentityPolicy = '"+v9+"';\n"+anchor)
  .replace('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preV9IdentityPolicy &&')
  .replaceAll('G.identity.policy_sha256 === preRefurbPolicy','(G.identity.policy_sha256 === preRefurbPolicy || G.identity.policy_sha256 === preV9IdentityPolicy)');
 assert(index.includes('production-guard.js?v=live-v8-20261211'));
 index=index.replace('production-guard.js?v=live-v8-20261211','production-guard.js?v=live-v9-identity-20261211');
 return{guard,index};
}
module.exports={build,v9,base};
if(require.main===module){
 const read=p=>cp.execFileSync('git',['show',base+':'+p],{cwd:root,encoding:'utf8'}).replace(/\r\n/g,'\n');
 const config=read('production-config.js');assert(config.includes('94592c516978c4725464d7995135ce007fa1d70dc42488712ac2fcabc2d2bba6'));
 const patched=build(read('production-guard.js'),read('index.html')),out=path.join(root,'output/live-v9-identity-20261211/FRONTEND-ONLY');
 fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'production-guard.js'),patched.guard);fs.writeFileSync(path.join(out,'index.html'),patched.index);
 fs.writeFileSync(path.join(out,'INSTALL.txt'),'V9 IDENTITY HOTFIX: frontend only.\nPublish only production-guard.js and index.html from this folder together.\nNo GS file or DB data change is required for this hotfix.\nThis is the V8 frontend accepting exactly the installed V9 policy with its existing action allowlist.\nUnknown policy, wrong DB/profile, missing modules and unsafe flags still fail closed.\nDo not mix with the V10 listing-FC release; V10 requires its full GS package.\nAgent has not pushed or deployed these files.\n');
 console.log('V9_IDENTITY_HOTFIX_BUILT '+out);
}
