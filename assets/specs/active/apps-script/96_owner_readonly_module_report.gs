// Editor-only source audit. No database, job, property, trigger or deployment changes.
function kmReadOnlyModuleReport20261210() {
  var profile = typeof RTR_PRODUCTION_PROFILE_ !== 'undefined' ? RTR_PRODUCTION_PROFILE_ : null;
  var stamps = profile && profile.module_stamps || [];
  var health = typeof SYS_MODULE_BUILD_STAMPS_ !== 'undefined' ? SYS_MODULE_BUILD_STAMPS_ : [];
  var reader = typeof sysGlobalValue_ === 'function' ? sysGlobalValue_ : null;
  var modules = stamps.map(function (m) {
    var actual = reader ? reader(m.symbol) : undefined;
    var info = health.filter(function (h) { return h.symbol === m.symbol; })[0];
    var present = actual !== null && actual !== undefined;
    return { file: info && info.file || '', symbol: m.symbol, expected: m.expected,
      actual: present ? String(actual).slice(0, 512) : null, optional: !!m.optional,
      matches: present ? String(actual) === m.expected : !!m.optional };
  });
  var report = { read_only: true, business_writes: 0, scope: 'EDITOR_HEAD_SOURCE_NOT_DEPLOYMENT',
    profile_present: !!profile, value_reader_present: !!reader,
    modules_ok: !!profile && !!reader && modules.length > 0 && modules.every(function (m) { return m.matches; }), modules: modules,
    mismatches: modules.filter(function (m) { return !m.matches; }) };
  console.log(JSON.stringify({ read_only: true, business_writes: 0, scope: report.scope,
    profile_present: report.profile_present, value_reader_present: report.value_reader_present,
    modules_ok: report.modules_ok, checked: modules.length, mismatch_count: report.mismatches.length }));
  report.mismatches.forEach(function (m) { console.log(JSON.stringify(m)); });
  return report;
}
