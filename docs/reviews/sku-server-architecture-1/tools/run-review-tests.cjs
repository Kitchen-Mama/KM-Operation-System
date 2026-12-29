'use strict';
const cp=require('node:child_process'),path=require('node:path');
if(globalThis.__KM_OFFLINE_IO_GUARD!=='km-no-io-guard/3')throw Error('OFFLINE_GUARD_REQUIRED');
const root=path.resolve(__dirname,'..');
const tests=['handler','principal-supabase','supabase-source','integrity','config-secrets'].map(n=>'server/test/'+n+'.test.ts');
const r=cp.spawnSync(process.execPath,['--require',path.join(__dirname,'offline-guard.cjs'),'--test','--test-reporter=tap','--test-concurrency=1',...tests],{cwd:root,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);
if(r.error)throw Error('REVIEW_TEST_PROCESS_FAILED');process.exitCode=r.status===0?0:1;
