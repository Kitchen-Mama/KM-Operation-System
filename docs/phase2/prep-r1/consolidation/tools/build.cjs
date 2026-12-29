'use strict';
// node --require <no-io-guard> tools/build.cjs <claude-2 input dir> <b1..b5> [--check]
const fs = require('node:fs'), path = require('node:path'), L = require('./lib.cjs');
if (!globalThis.__KM_OFFLINE_IO_GUARD) throw Error('GUARD_REQUIRED');
const root = path.resolve(__dirname, '..'), card = require('../design/' + process.argv[3] + '.cjs');
const { rows, expected } = L.build(card, path.resolve(process.argv[2]));
const csv = L.toCsv(rows), mdPath = path.join(root, card.md), md = L.inject(fs.readFileSync(mdPath, 'utf8'), L.renderTabs(card, rows));
if (process.argv[4] === '--check') {
  if (fs.readFileSync(path.join(root, card.csv), 'utf8').replace(/\r\n/g, '\n') !== csv || fs.readFileSync(mdPath, 'utf8').replace(/\r\n/g, '\n') !== md.replace(/\r\n/g, '\n')) throw Error('STALE_OUTPUT');
} else { fs.writeFileSync(path.join(root, card.csv), csv); fs.writeFileSync(mdPath, md); }
console.log(JSON.stringify({ card: card.id, sourceFieldsExpected: expected, sourceFieldsAccounted: rows.filter(r => r.now === 'KEEP').length, rows: rows.length, tabs: L.tabStats(rows) }));
