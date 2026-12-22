'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const d=require('../web/data/architecture.js'),brand=require('../web/data/brand.js'),org=require('../web/data/organization.js'),tasks=require('../web/data/tasks.js');
const children=id=>d.nodes.filter(n=>n.parent===id).map(n=>n.id);
test('brand and four companies follow Owner hierarchy while legacy rule identities remain',()=>{
 assert.deepEqual(children('organization'),['brand-culture','companies']);assert.deepEqual(children('brand-culture'),['brand-statement','brand-story','brand-playbook']);assert.deepEqual(children('companies'),['company-km','company-responsible-us','company-responsible-tw','kt']);assert.equal(d.nodes.find(n=>n.id==='roles').parent,'administration');assert.equal(d.nodes.length,102);
 assert.equal(org.companies.length,4);assert.deepEqual(org.companies.map(c=>c.departments.length),[9,5,5,9]);assert.deepEqual(org.companies.map(c=>c.sourceCode),['KM','RU','RT','KT']);
 assert(d.nodes.find(n=>n.id==='kt').editorialNotes[0].includes('法律名稱'));assert(d.nodes.find(n=>n.id==='kt').presentation.decisions.some(e=>e.sourceId==='kt'));
 for(const company of org.companies)for(const department of company.departments){assert(department.row>=5);for(const unit of department.units)for(const pos of unit.positions)assert(Number.isInteger(pos.row));}
});
test('full brand content retains source alternatives and does not silently approve copy',()=>{
 const statement=brand.documents['brand-statement'],text=JSON.stringify(statement);assert(text.includes('cooking more painful'));assert(text.includes('cooking less painful'));assert(statement.sections.find(s=>s.title.startsWith('Owner貼文')).collapsed);
 assert(brand.documents['brand-story'].sections[0].en[0].includes('despite arthritis'));assert(!brand.documents['brand-story'].sections[0].zh);
 const p=brand.documents['brand-playbook'];for(let i=0;i<=6;i++)assert(p.sections.some(s=>s.title.startsWith(i+' /')));assert(p.sections.at(-1).collapsed);assert(p.sections.find(s=>s.title==='0 / North Star').related==='brand-statement');
 const steps=tasks.tasks.find(t=>t.id==='ONE-O-10').steps;assert.equal(steps.find(s=>s.id==='brand-copy-review').done,false);assert.equal(steps.find(s=>s.id==='company-legal-name').done,false);assert.equal(new Set(tasks.tasks.map(t=>t.id)).size,tasks.tasks.length);assert(tasks.tasks.some(t=>t.id==='ONE-C-14'));assert.match(tasks.version,/^one-tasks-/);
});
test('all bare HTML entry points contain same visible release bootstrap without replacing workspace storage',()=>{
 for(const file of ['explore.html','tasks.html','index.html','network.html','standards.html']){const text=fs.readFileSync(path.join(__dirname,'../web',file),'utf8');assert(text.includes('data-handbook-release="20261221-r26"'),file);assert(text.includes('release-check.js?v=26'),file);}
 const source=fs.readFileSync(path.join(__dirname,'../web/release-check.js'),'utf8');assert(!/localStorage|sessionStorage|fetch\(|https?:/.test(source));assert(source.includes("window.addEventListener('pageshow'"));assert(source.includes("window.addEventListener('focus'"));
});
