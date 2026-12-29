'use strict';
const assert = require('node:assert/strict');
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
module.exports = function (name) {
  const res = [];
  return {
    assert,
    test(id, fn) { try { fn(); res.push({ id, ok: true }); } catch (e) { res.push({ id, ok: false, error: String(e.message).slice(0, 300) }); } },
    done() {
      const failed = res.filter(r => !r.ok), guardEvents = globalThis.__KM_OFFLINE_IO_EVENTS().length;
      console.log(JSON.stringify({ suite: name, data: 'SYNTHETIC', passed: res.length - failed.length, total: res.length, failed, guardEvents, ids: res.map(r => r.id) }));
      if (failed.length || guardEvents) process.exitCode = 1;
    }
  };
};
