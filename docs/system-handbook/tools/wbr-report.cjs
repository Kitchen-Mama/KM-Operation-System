'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const data=require('../web/data/project-roadmap.js');
function render(d){
 const w=d.weekly;
 return ['# '+d.project+'｜本期重點',
  '截至 '+d.asOf+'（台北） · 負責人：'+d.owner,
  '**目前狀態：** '+w.overall,
  '**已完成：**',...w.done.map(x=>'- '+x),
  '**下一個交付：** '+w.next,
  '**卡關與處理：** '+w.blockers,
  '**需要協助：** '+w.help,
  '**使用時程：** '+w.timing,
  '[專案項目]('+d.monday.itemUrl+')'+(d.monday.docUrl?' · [Roadmap]('+d.monday.docUrl+')':''),
  '詳細階段與工程紀錄另列於任務簡報，不納入週會口頭報告。'
 ].join('\n\n')+'\n';
}
if(require.main===module){const markdown=render(data);if(process.argv.includes('--write'))fs.writeFileSync(path.join(root,'PROJECT-ROADMAP.md'),markdown);console.log(JSON.stringify({version:data.version,markdown}));}
module.exports={render};
