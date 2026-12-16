'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const vm = require('node:vm');
const {buildBundleFromDisk} = require('./build-apps-script-bundle.js');

const root = path.resolve(__dirname, '../..');
const gs = path.join(root, 'assets/specs/active/apps-script');
const files = [
  '01_router.gs', '12_shipment_handlers.gs', '63_api_v1_system_health.gs',
  '90_generated_supply_planning_bundle.gs'
];
const release = 'shipment-carton-number-20261216-v1';
const previous = '62adde03be1e67348704ca1c2e20c4daf35d51461e5a8eb2662e41877372971a';
const sha = data => crypto.createHash('sha256').update(data).digest('hex');

function profileFrom(source) {
  return JSON.parse(source.match(/var RTR_PRODUCTION_PROFILE_ = (\{[\s\S]*?^\});/m)[1]);
}

function verify() {
  const inputs = files.map(file => fs.readFileSync(path.join(gs, file)));
  const [router, shipment, health, bundle] = inputs.map(input => input.toString('utf8'));
  const profile = profileFrom(router);
  const {policy_sha256: policy, ...policyBody} = profile;
  assert.equal(sha(JSON.stringify(policyBody)), policy, 'Router policy digest mismatch');
  assert.notEqual(policy, previous);
  assert.equal(profile.mixed_carton_numbering_enabled, true);
  const {blocked, module_stamps, ...publicProfile} = profile;
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'production-config.js'), 'utf8'), {window});
  assert.ok(isDeepStrictEqual(publicProfile, JSON.parse(JSON.stringify(window.KM_PRODUCTION_CONFIG_))),
    'Public config does not match the router profile');
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'assets/specs/active/po-main-release-policy.json'), 'utf8')).mixed_carton_numbering_release;
  assert.equal(meta.release, release);
  assert.equal(meta.policy_sha256, policy);
  assert.equal(meta.parent_policy_sha256, previous);
  assert.deepEqual(meta.allowed_added, []);
  assert.deepEqual(meta.reads_added, []);

  const healthStamps = JSON.parse(health.match(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?^\]);/m)[1]);
  function stamp(source, name) {
    return source.match(new RegExp('^var ' + name + ' = ["\']([^"\']+)["\'];', 'm'))[1];
  }
  const stamps = {
    RTR_BUILD_VERSION_: stamp(router, 'RTR_BUILD_VERSION_'),
    SHIPMENT_BUILD_VERSION_: stamp(shipment, 'SHIPMENT_BUILD_VERSION_'),
    SYS_BUILD_VERSION_: stamp(health, 'SYS_BUILD_VERSION_'),
    KM_BUNDLE_CONTENT_HASH_: stamp(bundle, 'KM_BUNDLE_CONTENT_HASH_')
  };
  assert.notEqual(stamps.SHIPMENT_BUILD_VERSION_, 'F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R71-SBX1G-R15F2-R15G-S2-TAX1-CP1-SC1R2-SCF1-N01-AD1B-AD3-AD4-DW1-DW2-MC1-REVIEW1-EUD1-NR1',
    'Shipment module stamp must change so partial backend sync fails closed');
  assert.ok(shipment.includes('packing_carton_numbers'), 'Shipment handler is not ready');
  for (const [symbol, expected] of Object.entries(stamps)) {
    assert.equal(module_stamps.find(item => item.symbol === symbol)?.expected, expected, symbol);
    assert.equal(module_stamps.find(item => item.symbol === symbol)?.optional, false, symbol);
    assert.equal(healthStamps.find(item => item.symbol === symbol)?.expected, expected, symbol);
  }
  const canonical = buildBundleFromDisk(path.join(root, 'assets/js/core'));
  assert.equal(canonical.hash, stamps.KM_BUNDLE_CONTENT_HASH_, 'Bundle does not match candidate core');
  const sandbox = {};
  vm.runInNewContext(bundle, sandbox);
  assert.equal(sandbox.KMPACK.NUMBERING_VERSION, 'MIXED_CARTON_NUMBERING_V1');
  assert.equal(typeof sandbox.KMPACK.renumber, 'function');
  return {inputs, policy, stamps};
}

function packageFiles() {
  const {inputs, policy, stamps} = verify();
  assert.equal(path.basename(root), 'candidate', 'Package only from the isolated candidate');
  const out = path.join(path.dirname(root), 'GS-UPDATE');
  assert.ok(fs.realpathSync(path.dirname(out)).replaceAll('\\', '/').endsWith('/outputs/shipment-carton-number-20261216'),
    'GS package must stay in ignored output');
  fs.mkdirSync(out);
  const manifest = {
    release, parent_policy_sha256: previous, previous_web_app_version: 402, policy_sha256: policy,
    bundle_source_hash: stamps.KM_BUNDLE_CONTENT_HASH_,
    module_stamps: stamps,
    numbering_version: 'MIXED_CARTON_NUMBERING_V1',
    manual_sync_required: true, deployed: false,
    files: files.map((file, index) => {
      const bytes = inputs[index];
      fs.writeFileSync(path.join(out, file), bytes, {flag:'wx'});
      return {file, sha256: sha(bytes), bytes: bytes.length};
    })
  };
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {flag:'wx'});
  console.log('SHIPMENT_CARTON_NUMBER_PACKAGE_PASS files=' + files.length + ' policy=' + policy);
}

if (require.main === module) packageFiles();
module.exports = {verify, profileFrom};
