(function(){
  'use strict';
  const source=new URL('release-info.js',document.currentScript.src),bar=document.createElement('div'),label=document.createElement('span'),notice=document.createElement('span'),reload=document.createElement('button');
  let pending=false,lastCheck=0;
  bar.id='handbook-release';bar.className='handbook-release';bar.setAttribute('aria-label','手冊版本');
  label.className='handbook-release-label';label.textContent='手冊 '+(document.documentElement.dataset.handbookLabel||document.documentElement.dataset.handbookRelease);
  notice.className='handbook-release-notice';notice.setAttribute('role','status');reload.type='button';reload.textContent='載入新版';reload.title='重新載入同一檔案；不清除任務與筆記';reload.hidden=true;
  bar.append(label,notice,reload);const header=document.querySelector('body > header');if(header)header.after(bar);else document.body.prepend(bar);
  reload.addEventListener('click',()=>{const id=window.KMHandbookRelease?.id;if(!/^[a-zA-Z0-9.-]{1,80}$/.test(id||''))return;const url=new URL(location.href);url.searchParams.set('release',id);location.replace(url.href);});
  document.addEventListener('DOMContentLoaded',()=>{const c=window.KMDelivery;if(!c)return;label.textContent+=' / '+(c.mode==='portable'?'Local Server候選':'Main來源副本');if(c.mode==='source'&&c.canonicalBase){const a=document.createElement('a'),page=location.pathname.split('/').pop();a.textContent='Local Server入口';a.href=c.canonicalBase+(['tasks.html','index.html','network.html','standards.html'].includes(page)?page:'explore.html');bar.append(a);}});
  function check(force=false){
    if(pending||document.visibilityState==='hidden'||(!force&&Date.now()-lastCheck<30000))return;
    pending=true;lastCheck=Date.now();const script=document.createElement('script'),url=new URL(source.href);url.searchParams.set('check',String(lastCheck));script.src=url.href;
    script.onload=()=>{pending=false;script.remove();const latest=window.KMHandbookRelease;if(!/^[a-zA-Z0-9.-]{1,80}$/.test(latest?.id||''))return;const changed=latest.id!==document.documentElement.dataset.handbookRelease;bar.dataset.update=String(changed);notice.textContent=changed?'磁碟已有 '+latest.label+'，目前分頁尚未更新。':'';reload.hidden=!changed;};
    script.onerror=()=>{pending=false;script.remove();notice.textContent='版本檢查未完成';};document.head.append(script);
  }
  window.addEventListener('focus',()=>check());window.addEventListener('pageshow',()=>check(true));document.addEventListener('visibilitychange',()=>check());check(true);
})();
