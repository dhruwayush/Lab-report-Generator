const test = require('node:test'), assert = require('node:assert');
require('../public/calc.js');
const L = globalThis.Lab, today = new Date(2026, 11, 27);
const filled = (type, more) => Object.assign(L.blank(type), { to: ['CMO', 'Office', 'District'], subject: 'S', reference: 'R', ulb: 'U', memo: '1', date: '12/12/2026' }, more);
const cube = more => filled('cube', { cast: '13/11/2026', test: '11/12/2026', loads: ['60', '59.2', '60.8'], ...more });

test('cube strength is load x 1000 / 225', () => {
  assert.deepEqual(L.compute(cube()), { each: [266.67, 263.11, 270.22], avg: 266.67 });
  assert.equal(L.check(cube(), today).ready, true);
});
test('core follows the lab sheet, rounding at each column', () => {
  const v = L.compute(filled('core', { h: ['150', '145', '142'], d: ['92', '92', '92'], loads: ['180000', '175000', '178000'] }));
  assert.deepEqual(v.rows.map(r => r.final), [34.35, 33.4, 33.62]);
  assert.equal(v.avg, 33.79); assert.equal(v.remark, 'Pass');
});
test('brick strength and water absorption', () => {
  const v = L.compute(filled('brick', { dry: ['2500', '', '', '', ''], wet: ['2800', '', '', '', ''], loads: ['14', '14.4', '13.8', '14.2', '13.9'] }));
  assert.equal(v.avg, 82.22); assert.equal(v.wa[0], 12); assert.equal(v.wa[1], null);
});
test('sand fineness modulus uses cumulative % retained', () => {
  const r = filled('sand'); r.samples.sand.total = '1000'; r.samples.sand.ret = ['', '', '', '0', '50', '150', '200', '250', '200', '120'];
  const v = L.compute(r).sand; assert.equal(v.fm, 3.12); assert.deepEqual(v.pass.slice(3), [100, 95, 80, 60, 35, 15, 3]);
});
test('pages that must not be issued are blocked', () => {
  const blocked = m => assert.equal(L.check(cube(m), today).ready, false, JSON.stringify(m));
  blocked({ loads: ['60', '', '60'] }); blocked({ loads: ['60', 'abc', '60'] }); blocked({ loads: ['60', '0', '60'] });
  blocked({ test: '28/12/2026' }); blocked({ test: '01/11/2026' }); blocked({ test: '31/02/2026' });
  blocked({ subject: 'नाली निर्माण' }); blocked({ fromPhoto: true });
});
test('a letter can never fill in a reading', () => {
  const r = L.fromLetter({ type: 'cube', loads: [60, 60, 60], cast: '1.2.2026', test: '01/03/2026' });
  assert.deepEqual(r.loads, ['', '', '']); assert.equal(r.test, ''); assert.equal(r.cast, '01/02/2026');
});
test('copied readings: unclear ones stay blank and need a tick', () => {
  const r = L.blank('cube'); assert.equal(L.applyReadings(r, { loads: [55.1, 'about 60', null], loadUnit: 't' }), 1);
  assert.deepEqual(r.loads, ['55.1', '', '']); assert.equal(r.fromPhoto && !r.checked, true);
});
