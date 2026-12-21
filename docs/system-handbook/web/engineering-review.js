(function(){
  'use strict';
  const M=window.KMEngineeringReview,C=window.KMDelivery;if(!M||!C?.repository)return;
  const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
  function withIcon(button,name,label){const icon=node('i');icon.dataset.lucide=name;button.prepend(icon);if(label){button.title=label;button.setAttribute('aria-label',label);}return button;}
  const dialog=node('dialog',null,'engineering-dialog'),form=node('form'),head=node('header'),title=node('h2','工程師驗收回報'),close=withIcon(node('button'), 'x','關閉驗收回報');close.type='button';head.append(title,close);form.append(head);
  const fields={};
  function field(key,label,kind,max){const row=node('label',label),input=node(kind==='textarea'?'textarea':kind==='select'?'select':'input');input.name=key;input.id='engineering-'+key;input.required=true;if(max)input.maxLength=max;if(kind==='textarea')input.rows=5;fields[key]=input;row.append(input);form.append(row);return input;}
  const task=field('taskId','任務ID','input',90);task.readOnly=true;
  const build=field('buildId','候選基準','input',120);build.readOnly=true;
  const commit=field('commit','實際檢查的Git Commit（40碼）','input',40);commit.pattern='[a-fA-F0-9]{40}';commit.autocomplete='off';
  const result=field('result','工程結論','select');for(const[value,label]of [['','尚未選擇'],['CONTINUE','可繼續（限本次範圍）'],['FIX_THEN_CONTINUE','修正後繼續'],['BLOCKED','暫停，待處理阻擋']]){const opt=node('option',label);opt.value=value;result.append(opt);}
  field('scope','檢查範圍','textarea',500);field('evidence','重現步驟／檔案行號／測試結果（勿附真資料或憑證）','textarea',1800);
  const status=node('p',null,'engineering-status');status.setAttribute('role','status');form.append(status);
  const footer=node('footer'),save=node('button','儲存本機草稿'),exportButton=node('button','匯出回報JSON'),submit=node('button','前往GitHub回報','primary');save.type='button';exportButton.type='button';submit.type='submit';footer.append(save,exportButton,submit);form.append(footer);dialog.append(form);document.body.append(dialog);
  withIcon(save,'save');withIcon(exportButton,'download');withIcon(submit,'external-link');
  let original='';const signature=()=>JSON.stringify(Object.values(fields).map(f=>f.value));
  function record(draft=false){return M.validate({format:'KM_ENGINEER_REVIEW_V1',taskId:task.value,buildId:build.value,commit:commit.value.trim(),result:result.value,scope:fields.scope.value.trim(),evidence:fields.evidence.value.trim(),ownerApproval:false},draft);}
  function showError(e){status.textContent=e.message==='ISSUE_TOO_LONG'?'回報網址太長，請縮短證據文字或匯出JSON。':'請補齊有效的Commit、工程結論、範圍與證據。';}
  function open(id){
    form.reset();task.value=id;build.value=C.buildId;fields.scope.value='DB structure / local synthetic candidate only';status.textContent='本機草稿；尚未送出GitHub，亦不代表Owner核准。';
    try{const all=JSON.parse(localStorage.getItem(M.KEY)||'{}'),draft=all[id];if(draft&&M.validate(draft,true))for(const key of ['commit','result','scope','evidence'])fields[key].value=draft[key];}catch(e){status.textContent='既有草稿未讀取，原資料保留。';}original=signature();dialog.showModal();
  }
  function closeDialog(){if(signature()!==original&&!confirm('尚有未儲存的工程回報，確定離開？'))return;dialog.close();}
  close.addEventListener('click',closeDialog);dialog.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
  window.addEventListener('beforeunload',e=>{if(dialog.open&&signature()!==original){e.preventDefault();e.returnValue='';}});
  save.addEventListener('click',()=>{try{const r=record(true),all=JSON.parse(localStorage.getItem(M.KEY)||'{}');if(!all||typeof all!=='object'||Array.isArray(all))throw Error('INVALID_DRAFT');const next={...all,[r.taskId]:r};if(Object.keys(next).length>100||new TextEncoder().encode(JSON.stringify(next)).length>300000)throw Error('DRAFT_LIMIT');localStorage.setItem(M.KEY,JSON.stringify(next));original=signature();status.textContent='已儲存本機草稿；尚未送出GitHub。';}catch(e){showError(e);}});
  exportButton.addEventListener('click',()=>{try{const r=record(),url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='km-engineer-review-'+r.taskId+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){showError(e);}});
  form.addEventListener('submit',e=>{e.preventDefault();try{const href=M.issueUrl(C,record());window.open(href,'_blank','noopener,noreferrer');status.textContent='尚未確認送出，是否建立成功以GitHub Issue頁為準。本機任務狀態未變更。';const a=node('a','開啟GitHub回報頁');a.href=href;a.target='_blank';a.rel='noopener';status.append(' ',a);}catch(err){showError(err);}});
  function install(){const detail=document.getElementById('task-detail'),id=detail?.dataset.task;if(!id||detail.querySelector('.engineering-actions'))return;const section=node('section',null,'detail-section engineering-actions'),h=node('h3','工程驗收'),report=withIcon(node('button','回報驗收'),'clipboard-check'),view=withIcon(node('a','查看GitHub回報'),'external-link');report.type='button';report.addEventListener('click',()=>open(id));view.href=M.searchUrl(C,id);view.target='_blank';view.rel='noopener';section.append(h,report,view);detail.append(section);window.lucide?.createIcons();}
  document.addEventListener('km-task-selected',install);install();
})();
