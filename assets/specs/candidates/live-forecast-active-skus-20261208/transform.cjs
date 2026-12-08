'use strict';
const assert = require('node:assert/strict');
function once(s,a,b) { assert.equal(s.split(a).length,2,'unique anchor: '+a.slice(0,90)); return s.replace(a,b); }
function section(s,name) {
  const a=s.indexOf('function '+name+'('), b=s.indexOf('\nfunction ',a+10);
  assert(a>=0&&b>a,name);return s.slice(a,b);
}
function transform(source,helper) {
  let s=source.replace(/\r\n/g,'\n');
  function edit(name,fn) { const old=section(s,name);s=once(s,old,fn(old)); }
  edit('openAddEventModal',f=>once(f,'  // Get current year','  _evtEditing_ = null;\n  _fcActiveSkuReset_();\n  // Get current year'));
  edit('proceedToFcMode',f=>once(f,"if (!_fcPrereqNeeded_(selectedMode) && !_fcBaseFcSourceMissing_(selectedMode))", "if (!_fcPrereqNeeded_(selectedMode) && !_fcBaseFcSourceMissing_(selectedMode) && !_fcActiveSkuNeeded_())"));
  edit('openRegularUpdateModal',f=>once(f,"if (_fcPrereqNeeded_('regular'))", "if (_fcPrereqNeeded_('regular') || _fcActiveSkuNeeded_())"));
  edit('_evtOpenLegacyModal_',f=>once(f,"if (_fcPrereqNeeded_('event'))", "if (_fcPrereqNeeded_('event') || _fcActiveSkuNeeded_())"));
  for(const name of ['_populateRegularScopeSelects','_populateEventScopeSelects','_fcRegularSiteOptions'])edit(name,f=>once(f,'var mkts = demoOn ? [] : _fcGetMarketplaces();','var mkts = demoOn ? [] : _fcActiveSkuMarketplaces_();'));
  const legacySkus="((window.KM && window.KM.DB && window.KM.DB.getMarketplaceSkus) ? window.KM.DB.getMarketplaceSkus() : [])";
  edit('_regularPopulateSkuDatalist',f=>once(f,"var mskus = (window.KM && window.KM.DB && window.KM.DB.getMarketplaceSkus) ? window.KM.DB.getMarketplaceSkus() : [];",'var mskus = _fcActiveSkuDemo_() ? '+legacySkus+' : _fcActiveSkuRows_(site);'));
  edit('_regularCandidateSkus',f=>{
    f=once(f,'  if (_regularMode() === \'single\') {',"  var demoOn = _fcActiveSkuDemo_();\n  var activeRows = demoOn ? [] : _fcActiveSkuRows_(site);\n  if (_regularMode() === 'single') {");
    f=once(f,'    if (!sku) return [];','    if (!sku || (!demoOn && !activeRows.some(function (r) { return up(r.sku) === up(sku); }))) return [];');
    return once(f,"var mskus = (window.KM && window.KM.DB && window.KM.DB.getMarketplaceSkus) ? window.KM.DB.getMarketplaceSkus() : [];",'var mskus = demoOn ? '+legacySkus+' : activeRows;');
  });
  edit('_evtScopedMskus',f=>once(f,'  var site = _evtSelectedSite();',"  if (!_fcActiveSkuDemo_() && !_fcActiveSkuHistorical_()) return _fcActiveSkuRows_(_evtSelectedSite());\n  var site = _evtSelectedSite();"));
  edit('_fcPrereqAndSources_',f=>once(f,'_fcEnsureEventSource_(mode)]','_fcEnsureEventSource_(mode), _fcActiveSkuLoad_()]'));
  return s+'\n'+helper.replace(/\r\n/g,'\n');
}
module.exports={transform,section};
