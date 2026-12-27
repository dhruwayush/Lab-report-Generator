const test = require('node:test'), assert = require('node:assert');
require('../public/calc.js'); require('../public/records.js');
const L = globalThis.Lab, R = globalThis.Records, today = new Date(2026, 11, 27);
const cube = (subject, more) => Object.assign(L.blank('cube'), { to: ['CMO', 'Nagar Panchayat Example', 'Distt Baloda Bazar'], subject, reference: 'Your letter No. 12/A date 01/12/2026', memo: '7', date: '12/12/2026', cast: '13/11/2026', test: '11/12/2026', loads: ['60', '59.2', '60.8'] }, more);
const S = 'Test Result of C.C. cube for construction of drain Ward 3 vide Agency M/s Ram Kumar Verma, Palari  Agreement No. 12  Date 01/11/2026';

test('contractor is found and replaced inside the subject', () => {
  const r = cube(S); assert.equal(R.contractorOf(r), 'M/s Ram Kumar Verma, Palari');
  R.setContractor(r, 'M/s Other'); assert.match(r.subject, /Agency M\/s Other Agreement No\. 12 Date/);
  const n = cube('Test Result of cube for a drain'); assert.equal(R.contractorOf(n), ''); R.setContractor(n, 'A B'); assert.equal(R.contractorOf(n), 'A B');
  const c = Object.assign(L.blank('core'), { ulb: 'NP X - CC road, vide contractor Shri A B Palari, W.O. No. 5 dt 1/1/2026' }); assert.equal(R.contractorOf(c), 'Shri A B Palari');
});
test('names come only from finished pages, most used first', () => {
  const half = cube(S.replace('Verma', 'Vrma'), { loads: ['', '', ''] });
  const n = R.names([{ reports: [cube(S), half] }, { reports: [cube(S.replace('M/s Ram Kumar Verma', 'Shri X Y')), cube(S)] }], today);
  assert.deepEqual(n.contractors, ['M/s Ram Kumar Verma, Palari', 'Shri X Y, Palari']); assert.equal(n.offices.length, 1);
});
test('a slip is caught, a different office or person is not', () => {
  const o = ['Sub Divisional Officer, P.W.D., Sub Division Kasdol', 'CMO, Nagar Panchayat Palari, Distt Baloda Bazar'];
  assert.equal(R.suggest('Sub Divisional Officer, P.W.D., Sub Division Palari', o), null);
  assert.equal(R.suggest('CMO, Nagar Panchayat Kasdol, Distt Baloda Bazar', o), null);
  assert.equal(R.suggest('Sub Divisional Officer, PWD, Sub Divison Kasdole', o), o[0]);
  assert.equal(R.suggest(o[0], o), null);
  assert.equal(R.suggest('Shri Ram Kumar Varma, Palari', ['M/s Ram Kumar Verma, Palari']), 'M/s Ram Kumar Verma, Palari');
  assert.equal(R.suggest('Raj Kumar Sahu Palari', ['Ram Kumar Verma, Palari']), null);
});
test('search needs every word, in any order', () => {
  const r = cube(S); assert.ok(R.matches(r, 'verma 12/a', '')); assert.ok(R.matches(r, 'WARD drain', 'cube'));
  assert.ok(!R.matches(r, 'verma bhatapara', '')); assert.ok(!R.matches(r, 'verma', 'core'));
});
test('register gives results only for pages that can be issued', () => {
  const [head, a, b] = R.register([cube(S, { date: '13/12/2026', loads: ['60', '', '60'] }), cube(S)], today);
  assert.equal(head.length, a.length); assert.equal(head.length, R.WIDTHS.length);
  assert.deepEqual([a[0], a[6], a[12], a[13]], [1, 'M/s Ram Kumar Verma, Palari', '266.67 kg/cm2', 'Ready']); assert.deepEqual([b[12], b[13]], ['', 'Not finished']);
});
test('register shows pages downloaded with blanks, without inventing a result', () => {
  const [, a, b, c] = R.register([cube(S, { reference: '', blankOk: true }), cube(S, { loads: ['60', '', '60'], blankOk: true }), cube(S, { reference: '' })], today);
  assert.deepEqual([a[12], a[13], b[12], b[13], c[12], c[13]], ['266.67 kg/cm2', 'Issued with blanks', '', 'Issued with blanks', '', 'Not finished']);
  for (const t in L.TYPES) assert.equal(typeof R.register([Object.assign(L.blank(t), { blankOk: true })], today)[1][12], 'string', t);
});
