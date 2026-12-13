'use strict';
// AZR release v3 identity (2026-12-13): v2 (AI Plan zero refresh + continue contract) plus the 42_ ONGOING_DISPLAY
// request-internal New-listing index (recoWsApplyConditionView_). Cumulative over the Live parent 77611f73.
// Regenerates 90_ through the reviewed publication tool, stamps 24_, recomputes the production policy hash, keeps the
// previous policy accepted by the fail-closed guard (AI Plan itself stays disabled until the backend matches), bumps
// the frontend cache markers and writes a LOCAL install package under output/ (git-ignored). Never deploys.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), assert = require('node:assert/strict'), cp = require('node:child_process');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), CRLF = CR + LF;
const root = path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/', release = 'ai-plan-zero-refresh-20261213-v3';
const parent = '0c41d5b9e72182f007837e0ba7697dcdfb8e99aad90e604a18ac4caede022ce7', parentCommit = '77611f73';
const v2Policy = '823a35b94d6a2d2fa5f4a0c2e35ef0ad2961a7e54a0125996a3a995fd3d76109';
const recoTail = '-READYFCZERO1', recoNextTail = '-READYFCZERO1-CONDVIEWIDX1';
const rpoOld = 'ORDER-AI-QUANTITY-20261211-24-V2', rpoNext = rpoOld + '-ZEROMONTH1';
const raw = f => fs.readFileSync(path.join(root, f), 'utf8');
const read = f => raw(f).split(CRLF).join(LF);
// keep each file's own line endings
const write = (f, s) => { const crlf = fs.existsSync(path.join(root, f)) && raw(f).indexOf(CRLF) !== -1; fs.writeFileSync(path.join(root, f), crlf ? s.split(CRLF).join(LF).split(LF).join(CRLF) : s); };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const swapAll = (f, a, b) => { const s = read(f); if (s.indexOf(a) === -1) return false; write(f, s.split(a).join(b)); return true; };

// 1. 90_ + bundle-hash pins (01_/63_) through the reviewed publication tool (AST-equivalent, comment-stripped)
cp.execFileSync(process.execPath, [path.join(__dirname, 'build-published-supply-bundle.cjs')], { cwd: root, stdio: 'inherit' });
const built = require('./build-apps-script-bundle.js').buildBundleFromDisk(path.join(root, 'assets/js/core'));

// 2. 24_ module stamp (the file changed this round) in 24_ and both pins
if (read(gs + '24_recommendation_orchestrator.gs').indexOf("'" + rpoNext + "'") === -1) {
  for (const f of ['24_recommendation_orchestrator.gs', '01_router.gs', '63_api_v1_system_health.gs']) assert(swapAll(gs + f, rpoOld, rpoNext), 'stamp missing in ' + f);
}

// 2b. 42_ module stamp (changed by the condition-view index) in both pins; 42_ itself already carries it
const reco = (read(gs + '42_api_v1_recommendation_workspace.gs').match(/var RECO_WS_BUILD_VERSION_ = "([^"]+)"/) || [])[1];
assert(reco && reco.endsWith(recoNextTail), '42_ stamp not bumped');
const recoOld = reco.slice(0, reco.length - recoNextTail.length) + recoTail;
for (const f of ['01_router.gs', '63_api_v1_system_health.gs']) { const t = read(gs + f); if (t.indexOf('"' + reco + '"') === -1) assert(swapAll(gs + f, '"' + recoOld + '"', '"' + reco + '"'), '42_ pin missing in ' + f); }

// 3. production policy hash over the updated profile
const ctx = {}; vm.runInNewContext(read(gs + '01_router.gs'), ctx);
const current = ctx.RTR_PRODUCTION_PROFILE_.policy_sha256, profile = Object.assign({}, ctx.RTR_PRODUCTION_PROFILE_); delete profile.policy_sha256;
const hash = sha(JSON.stringify(profile));
const policyFile = 'assets/specs/active/po-main-release-policy.json', policy = JSON.parse(read(policyFile));
assert(current === parent || current === v2Policy || current === hash || (policy.ai_plan_zero_refresh_release && policy.policy_sha256 === current), 'unexpected current policy ' + current);
for (const f of [gs + '01_router.gs', 'production-config.js']) if (current !== hash) assert(swapAll(f, current, hash), 'policy missing in ' + f);

// 4. the guard keeps accepting the parent backend (old backend -> AI Plan disabled by orderAiReady, other pages unchanged)
let guard = read('production-guard.js');
if (guard.indexOf('var preZeroRefreshPolicy') === -1) {
  const pairs = [
    ['    var preReadyFcPolicy', "    var preZeroRefreshPolicy = '" + parent + "';" + LF + '    var preReadyFcPolicy'],
    ['p.policy_sha256 !== preReadyFcPolicy &&', 'p.policy_sha256 !== preZeroRefreshPolicy && p.policy_sha256 !== preReadyFcPolicy &&'],
    ['(G.identity.policy_sha256 === preReadyFcPolicy ||', '(G.identity.policy_sha256 === preZeroRefreshPolicy || G.identity.policy_sha256 === preReadyFcPolicy ||']
  ];
  for (const [a, b] of pairs) { assert.equal(guard.split(a).length, 2, 'guard anchor ' + a); guard = guard.split(a).join(b); }
  write('production-guard.js', guard);
}

// 4b. the v2 candidate backend (never deployed, but installable) is accepted the same way
guard = read('production-guard.js');
if (guard.indexOf('var preZeroRefreshV2Policy') === -1) {
  const pairs = [
    ['    var preZeroRefreshPolicy', "    var preZeroRefreshV2Policy = '" + v2Policy + "';" + LF + '    var preZeroRefreshPolicy'],
    ['p.policy_sha256 !== preZeroRefreshPolicy &&', 'p.policy_sha256 !== preZeroRefreshV2Policy && p.policy_sha256 !== preZeroRefreshPolicy &&'],
    ['(G.identity.policy_sha256 === preZeroRefreshPolicy ||', '(G.identity.policy_sha256 === preZeroRefreshV2Policy || G.identity.policy_sha256 === preZeroRefreshPolicy ||']
  ];
  for (const [a, b] of pairs) { assert.equal(guard.split(a).length, 2, 'guard anchor ' + a); guard = guard.split(a).join(b); }
  write('production-guard.js', guard);
}

// 5. frontend cache markers for the files this release changes
let html = read('index.html');
for (const f of ['production-config.js', 'production-guard.js', 'assets/js/pages/request-order.js', 'assets/js/api/operation-system-db-api.js']) {
  const key = 'src="' + f + '?v=', at = html.indexOf(key); assert(at !== -1, 'index tag ' + f);
  const start = at + key.length, end = html.indexOf('"', start);
  html = html.slice(0, start) + release + html.slice(end);
}
write('index.html', html);

// 6. release policy record
policy.policy_sha256 = hash;
policy.ai_plan_zero_refresh_release = { release, parent_commit: parentCommit, parent_policy_sha256: parent,
  zero_refresh_month_contract: '68_ ra10Month_ (project time zone) injected into KMRDV2P; unknown month fails closed',
  continue_write_timeout_ms: 180000, ongoing_condition_view_index: '42_ recoWsApplyConditionView_ indexes New listings once per request; output unchanged (parity test)', previous_candidate_policy_sha256: v2Policy, schema_changes: [], new_calculate_required: false, live_business_writes: 0 };
write(policyFile, JSON.stringify(policy, null, 2) + LF);

// 7. local install package (output/ is git-ignored)
const files = ['01_router.gs', '24_recommendation_orchestrator.gs', '42_api_v1_recommendation_workspace.gs', '63_api_v1_system_health.gs', '90_generated_supply_planning_bundle.gs'];
const out = path.join(root, 'output', 'ai-plan-zero-refresh-20261213-v3', 'GS-UPDATE'), hashes = {};
fs.mkdirSync(out, { recursive: true });
for (const f of files) { const s = read(gs + f); new vm.Script(s, { filename: f }); hashes[f] = sha(s); fs.writeFileSync(path.join(out, f), s); }
const fixtureFile = 'assets/tests/fixtures/shipment-progress-20261210.json', fixture = JSON.parse(read(fixtureFile));
fixture.release = release; for (const f of files) if (Object.prototype.hasOwnProperty.call(fixture.normalized_sha256, f)) fixture.normalized_sha256[f] = hashes[f];
write(fixtureFile, JSON.stringify(fixture, null, 2) + LF);
const handoff = 'docs/handoffs/AI_PLAN_ZERO_REFRESH_TIMEOUT_20261213.md';
if (fs.existsSync(path.join(root, handoff))) fs.copyFileSync(path.join(root, handoff), path.join(out, 'INSTALL.md'));
fs.writeFileSync(path.join(out, 'MANIFEST.json'), JSON.stringify({ release, parent_commit: parentCommit, delta_files: files, policy_sha256: hash,
  parent_policy_sha256: parent, bundle_content_hash: built.hash, normalized_lf_sha256: hashes, bundle_rebuild_required: true,
  new_calculate_required: false, cloud_deployed_by_agent: false, live_business_writes: 0 }, null, 2) + LF);
console.log(JSON.stringify({ out, files, policy_sha256: hash, bundle_hash: built.hash }));
