(function(){
  'use strict';
  function element(tag,text,className){
    const el=document.createElement(tag);if(className)el.className=className;if(text)el.textContent=text;return el;
  }
  function brandDocument(doc){
    const box=element('div',null,'brand-document'),languages=['zh','en'].filter(lang=>doc.sections.some(s=>s[lang]?.length));
    const modes=element('div',null,'brand-languages');modes.setAttribute('role','group');modes.setAttribute('aria-label','品牌內容語言');
    const buttons=languages.map(lang=>{const b=element('button',lang==='zh'?'中文':'English');b.type='button';b.dataset.brandLanguage=lang;b.addEventListener('click',()=>choose(lang));modes.append(b);return b;});
    if(languages.length>1)box.append(modes);
    for(const part of doc.sections){
      const section=element(part.collapsed?'details':'section',null,'brand-copy-section');
      section.append(element(part.collapsed?'summary':'h3',part.title));
      if(part.source==='playbook')section.append(element('p','附件 Playbook 版本','brand-source-label'));
      for(const lang of languages){if(!part[lang]?.length)continue;const text=element('div');text.dataset.brandLang=lang;text.lang=lang==='zh'?'zh-Hant':'en';for(const p of part[lang])text.append(element('p',p));section.append(text);}
      if(part.related){const a=element('a','Brand Statement');a.href='explore.html?mode=directory&node='+encodeURIComponent(part.related);section.append(a);}
      box.append(section);
    }
    function choose(lang){buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.brandLanguage===lang)));box.querySelectorAll('[data-brand-lang]').forEach(p=>{const parent=p.parentElement,has=parent.querySelector('[data-brand-lang="'+lang+'"]');p.hidden=Boolean(has)&&p.dataset.brandLang!==lang;});}
    choose(languages[0]);return box;
  }
  function organization(company){
    const box=element('section',null,'company-organization');box.setAttribute('aria-label','公司部門層級');
    box.append(element('p','來源公司：'+company.sourceName+' / '+company.sourceCode,'brand-source-label'));
    for(const department of company.departments){
      const details=element('details',null,'department');details.append(element('summary',department.name+' / '+department.code));
      const units=element('ul');
      for(const unit of department.units){const li=element('li'),label=unit.name||unit.code;if(label)li.append(element('strong',label+(unit.code&&unit.code!==label?' / '+unit.code:'')));const positions=element('ul');for(const p of unit.positions){const row=element('li',(p.name?p.name+' / ':'')+p.code);row.title='來源列 '+p.row;positions.append(row);}if(positions.children.length)li.append(positions);units.append(li);}
      details.append(units);box.append(details);
    }
    box.append(element('p','部門與市場名稱是來源編碼，不代表人員名冊、即時站點或已生效的RBAC。','brand-source-label'));return box;
  }
  function render(node,sources,addQuestionAction){
    const view=window.KMNodePresentation.sections(node),fragment=document.createDocumentFragment();
    fragment.append(element('p',view.overview,'km-body node-overview'));
    if(node.editorialNotes?.length){const note=element('aside',null,'editorial-notes');note.setAttribute('aria-label','原文待核對');for(const text of node.editorialNotes)note.append(element('p',text));fragment.append(note);}
    if(node.brandDocument)fragment.append(brandDocument(node.brandDocument));
    if(node.companyOrganization)fragment.append(organization(node.companyOrganization));
    if(node.id==='global-marketplace-warehouse'){const a=element('a','Global Marketplace & Warehouse','node-primary-action');a.href='network.html';const i=element('i');i.dataset.lucide='arrow-up-right';a.append(i);fragment.append(a);}
    const groups=[
      ['decisions','已定內容',view.decisions],
      ['blueprint','藍圖規則／流程',view.state.filter(entry=>entry.kind==='blueprint')],
      ['future','未來方向',view.state.filter(entry=>entry.kind==='future')],
      ['state','落地狀態',view.state.filter(entry=>entry.kind!=='blueprint'&&entry.kind!=='future')],
      ['questions','待確認',view.questions]
    ];
    for(const [key,title,entries] of groups){
      if(!entries.length)continue;
      const section=element('section',null,'node-section');section.dataset.section=key;
      const list=element('ul',null,'node-section-list');
      const rows=entries.map(entry=>{
        const row=element('li',null,'km-body');
        if(entry.label){const badge=element('span',entry.label,'km-tag node-evidence');badge.dataset.kind=entry.kind;row.append(badge);}
        row.append(element('span',entry.text,'node-entry-text'));
        const source=sources[entry.sourceId];
        if(source){
          const link=element('a','來源','km-tag node-evidence-link');link.href=source.href;link.target='_blank';link.rel='noopener';
          link.title=source.label;link.setAttribute('aria-label','來源：'+source.label);row.append(' ',link);
        }
        if(key==='questions'&&addQuestionAction)row.append(addQuestionAction(entry.text));
        return row;
      });
      const visible=rows.length>3?3:rows.length;
      list.append(...rows.slice(0,visible));
      section.append(element('h3',title,'km-h6'),list);
      if(visible<rows.length){
        const more=element('details',null,'node-section-more'),remaining=element('ul',null,'node-section-list');
        remaining.append(...rows.slice(visible));more.append(element('summary','另有 '+(rows.length-visible)+' 項','km-tag'),remaining);section.append(more);
      }
      fragment.append(section);
    }
    return fragment;
  }
  window.KMNodeDetails={render};
})();
