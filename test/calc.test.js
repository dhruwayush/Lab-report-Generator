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
const mix = more => Object.assign(L.mixRow('mss'), { A: '500', B: '4', C: '469.24', D: '8.53', E: '2.03' }, more);
test('bitumen content by extraction matches the lab worksheet', () => {
  const r = filled('bitumen', { rows: [mix()] }); assert.equal(L.compute(r).rows[0].bit, 4.84); assert.equal(L.check(r, today).ready, true);
  const no = m => assert.equal(L.check(filled('bitumen', { rows: [mix(m)] }), today).ready, false, JSON.stringify(m));
  no({ E: '' }); no({ D: '3' }); no({ C: '600' }); no({ total: '1000' }); no({ A: '', B: '', C: '', D: '', E: '' });
});
test('sieve lists: units, order, and no weight lost when the list changes', () => {
  assert.deepEqual(L.sieveList('600 micron, 90mm 4.75').map(s => s.mm), [90, 4.75, 0.6]); assert.equal(L.sieveList('90, big'), null);
  const r = filled('wbm', { total: '2000', ret: { 90: '0', 63: '26', 53: '1436', 45: '396', '22_4': '120' } });
  assert.deepEqual(L.compute(r).pass, [100, 98.7, 26.9, 7.1, 1.1]); assert.equal(L.check(r, today).ready, true);
  r.sieves = '90, 63, 53, 45'; assert.equal(L.check(r, today).ready, false);
});
test('soil: plasticity index, NP, and limits that cannot be right', () => {
  const s = more => filled('soil', { rows: [Object.assign(L.soilRow(), more)] });
  assert.equal(L.compute(s({ ll: '25', pl: '16' })).rows[0].pi, 9); assert.equal(L.compute(s({ ll: '25', pl: 'np' })).rows[0].pi, 'NP');
  assert.equal(L.check(s({ ll: '25', pl: 'NP' }), today).ready, true); assert.equal(L.check(s({ ll: '15', pl: '16' }), today).ready, false); assert.equal(L.check(s({}), today).ready, false);
});
test('field density follows the sheet step by step', () => {
  const r = filled('density', { rows: [{ loc: 'Km. 1/6', cutter: '899.2', wet: '2798.7', vol: '991', w: '9', mdd: '1.83' }] });
  assert.deepEqual(L.compute(r).rows[0], { soil: 1899.5, bulk: 1.92, dry: 1.76, comp: 96.17 }); assert.equal(L.check(r, today).ready, true);
  r.rows[0].wet = '800'; assert.equal(L.check(r, today).ready, false);
});
test('new tests: letter gives rows but no readings; readings land by row and sieve', () => {
  const r = L.fromLetter({ type: 'bitumen', mixes: ['mss', 'Something else'], rows: [{ A: 500 }] });
  assert.equal(r.rows[1].name, 'Something else'); assert.equal(r.rows[0].A, '');
  assert.equal(L.applyReadings(r, { rows: [{ A: 500, B: 4, total: 1000, ret: { '13.2 mm': 0, 11.2: 90, 99: 5 } }, null] }), 5);
  assert.deepEqual(r.rows[0].ret, { '13_2': '0', '11_2': '90' }); assert.equal(r.rows[1].A, '');
  const d = L.fromLetter({ type: 'density', material: 'Earthen Shoulder', points: ['Km. 1/2', 'Km. 1/4'] }); assert.equal(d.rows.length, 2); assert.equal(d.rows[0].cutter, '');
});
test('doubtful words: kept while in the box, gone once changed, a note if they are nowhere', () => {
  const r = L.fromLetter({ type: 'cube', subject: 'vide Agency Ram Verma', to: ['CMO', 'NP Palari', ''], cast: '1.2.2026', doubts: [{ field: 'subject', text: 'Verma', note: 'or Varma', page: 1 }, { field: 'to[1]', text: 'Palari' }, { field: 'cast', text: '1.2.2026' }, { field: 'reference', text: '99' }, { field: 'loads.0', text: '6' }] });
  assert.deepEqual(L.openDoubts(r).map(d => d.field), ['subject', 'to.1', 'cast']); assert.equal(r.unsure.length, 2);
  r.subject = 'vide Agency Ram Varma'; assert.equal(L.openDoubts(r).length, 2);
});
test('blanks may be printed on request, but not wrong, future or unticked entries', () => {
  const can = m => L.check(cube(m), today).canBlank;
  assert.equal(can({ loads: ['60', '', '60'] }), true); assert.equal(can({ reference: '', to: ['', '', ''], cast: '' }), true); assert.equal(can({}), false); // nothing blank
  assert.equal(can({ loads: ['60', 'x', ''] }), false); assert.equal(can({ loads: ['', '', ''], test: '28/12/2026' }), false);
  assert.equal(can({ loads: ['60', '', '60'], fromPhoto: true }), false); assert.equal(can({ loads: ['60', '', '60'], fromPhoto: true, checked: true }), true);
  assert.equal(L.compute(cube({ loads: ['60', '', '60'] })).avg, null); // no average from part of the set
});
