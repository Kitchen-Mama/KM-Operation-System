const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { extract } = require('./ad4/extract.cjs');
const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/purchase-order-overview.js'), 'utf8');
const names = ['_poSendLockMessage_', '_poCanWaitForLock_', '_poIssueWithLockWait_'];
const functions = extract(source.replace(/^ {4}/gm, ''), n => names.includes(n), () => false).map(f => f.text).join('\n');
const busy = { success: false, stage: 'lock', code: 'PO_LOCK_UNAVAILABLE', zero_write: true, retryable: true };
const payload = { purchase_order_id: 'SYN-PO', transition: 'issue', actor: 'fixture' };
const clone = v => JSON.parse(JSON.stringify(v));
function world(answers) {
  const calls = [], delays = [], progress = [];
  const c = vm.createContext({ Promise, setTimeout(fn, ms) { delays.push(ms); queueMicrotask(fn); },
    window: { KM: { DB: { updatePurchaseOrderStatus(p) {
      calls.push(clone(p)); const answer = answers.shift();
      return answer && answer.reject ? Promise.reject(answer.value) : Promise.resolve(answer);
    } } } }
  });
  vm.runInContext(functions, c);
  return { c, calls, delays, progress, run(fn) { return c._poIssueWithLockWait_(payload, fn || (label => { progress.push(label); return true; })); } };
}
const errorOf = envelope => Object.assign(new Error('Fixture refusal'), { envelope, kmServerAnswered: true });

for (const rejected of [false, true]) test((rejected ? 'thrown' : 'resolved') + ' pre-start refusal waits and succeeds with identical input', async () => {
  const first = rejected ? { reject: true, value: errorOf({ ...busy }) } : { ...busy };
  const w = world([first, { order_status: 'issued' }]);
  const r = await w.run();
  assert.equal(r.order_status, 'issued'); assert.deepEqual(w.calls, [payload, payload]);
  assert.deepEqual(w.delays, [1200]); assert.deepEqual(w.progress, ['Waiting...', 'Sending...']);
});

for (const rejected of [false, true]) test((rejected ? 'thrown' : 'resolved') + ' continuous contention has two retries maximum', async () => {
  const w = world(Array.from({ length: 4 }, () => rejected ? { reject: true, value: errorOf({ ...busy }) } : { ...busy }));
  let env;
  if (rejected) { await assert.rejects(w.run(), e => { env = e.envelope; return true; }); }
  else env = await w.run();
  assert.equal(w.calls.length, 3); assert.deepEqual(w.delays, [1200, 2400]);
  assert.equal(env.client_lock_retries, 2);
  assert.match(w.c._poSendLockMessage_(env), /no further attempts/);
});

for (const patch of [
  { success: true }, { stage: 'document_generation' }, { zero_write: false }, { zero_write: 'true' },
  { retryable: false }, { retryable: undefined }, { code: 'PO_LOCK_ERROR' },
  { writes_performed: 1 }, { files_created: 1 }, { document_id: 'D' }, { partial_file_id: 'F' },
  { document_generation: { reason: 'LOCK_UNAVAILABLE' } }, { data: { document_id: 'D' } }, { data: { zero_write: false } }
]) test('unsafe or unproven refusal is never retried: ' + JSON.stringify(patch), async () => {
  const env = { ...busy, ...patch }, error = errorOf(env), w = world([{ reject: true, value: error }]);
  await assert.rejects(w.run(), e => e === error);
  assert.equal(w.calls.length, 1); assert.deepEqual(w.delays, []);
});

for (const value of [new Error('Failed to fetch'), new SyntaxError('Not JSON'), null, 'unknown']) {
  test('transport or unreadable outcome never repeats: ' + String(value), async () => {
    const w = world([{ reject: true, value }]);
    let caught = false;
    try { await w.run(); } catch (e) { caught = true; assert.equal(e, value); }
    assert.equal(caught, true); assert.equal(w.calls.length, 1); assert.deepEqual(w.delays, []);
  });
}

test('a timed-out retry stops without a third attempt', async () => {
  const error = new Error('Timed out; outcome unknown'), w = world([{ ...busy }, { reject: true, value: error }]);
  await assert.rejects(w.run(), e => e === error); assert.equal(w.calls.length, 2);
});

test('leaving the card while waiting prevents another dispatch', async () => {
  const w = world([{ ...busy }]); let progress = 0;
  const result = await w.run(() => ++progress === 1);
  assert.equal(w.calls.length, 1); assert.equal(result.code, 'PO_LOCK_UNAVAILABLE');
});

test('the initial refusal is preserved when the UI cannot hold the operation', async () => {
  const w = world([{ ...busy }]);
  await w.run(() => false); assert.equal(w.calls.length, 1); assert.deepEqual(w.delays, []);
});

test('mutating a dispatched body cannot change the continuation intent', async () => {
  const w = world([{ ...busy }, { order_status: 'issued' }]);
  const dispatch=w.c.window.KM.DB.updatePurchaseOrderStatus;
  w.c.window.KM.DB.updatePurchaseOrderStatus=p=>{const answer=dispatch(p);p.purchase_order_id='MUTATED';return answer;};
  await w.run(); assert.deepEqual(w.calls, [payload, payload]);
  assert.deepEqual(payload, { purchase_order_id: 'SYN-PO', transition: 'issue', actor: 'fixture' });
});
