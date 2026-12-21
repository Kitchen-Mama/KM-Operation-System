(function(root){
  'use strict';
  const KEY='km.one.engineering-review.drafts.v1',results=['CONTINUE','FIX_THEN_CONTINUE','BLOCKED'];
  function validate(r,draft=false){
    if(!r||typeof r.commit!=='string'||r.format!=='KM_ENGINEER_REVIEW_V1'||!/^[-A-Za-z0-9_]{1,90}$/.test(r.taskId)||!(results.includes(r.result)||draft&&r.result==='')||!(draft?/^[a-f0-9]{0,40}$/i:/^[a-f0-9]{40}$/i).test(r.commit||''))throw Error('INVALID_REVIEW');
    for(const[k,max]of [['buildId',120],['scope',500],['evidence',1800]])if(typeof r[k]!=='string'||(!draft||k==='buildId')&&!r[k].trim()||r[k].length>max)throw Error('INVALID_'+k.toUpperCase());
    if(r.ownerApproval!==false)throw Error('NOT_OWNER_APPROVAL');return r;
  }
  function issueUrl(config,record){
    const r=validate(record);if(!/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.repository||''))throw Error('INVALID_REPOSITORY');
    const title='[KM-REVIEW]['+r.taskId+'] '+r.result;
    const body=['TASK:'+r.taskId,'BUILD:'+r.buildId,'COMMIT:'+r.commit.toLowerCase(),'','## Engineering conclusion',r.result,'','## Scope',r.scope,'','## Evidence / reproduction / findings',r.evidence,'','## Boundaries','Engineering review only. Not Owner approval, production acceptance, a deployment, data-export approval or a writer cutover.','No credentials, personal paths, real business rows or customer data in this issue.'].join('\n');
    const url='https://github.com/'+config.repository+'/issues/new?'+new URLSearchParams({title,body}).toString();if(url.length>7500)throw Error('ISSUE_TOO_LONG');return url;
  }
  function searchUrl(config,taskId){if(!/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.repository||'')||!/^[-A-Za-z0-9_]{1,90}$/.test(taskId))throw Error('INVALID_REPOSITORY');return 'https://github.com/'+config.repository+'/issues?'+new URLSearchParams({q:'is:issue "TASK:'+taskId+'"'}).toString();}
  const api={KEY,results,validate,issueUrl,searchUrl};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KMEngineeringReview=api;
})(typeof globalThis!=='undefined'?globalThis:this);
